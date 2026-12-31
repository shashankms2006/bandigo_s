import type { OrderItemEntry, OrderItemStatus, OrderRecord, OrderStatus } from './types';

export const AUTO_HIDE_GRACE_MS = 5 * 60 * 1000; // 5 minutes

export type OrderTimeUrgency = 'green' | 'orange' | 'red';

export interface OrderTimeStyle {
  urgency: OrderTimeUrgency;
  elapsedMinutes: number;
  elapsedLabel: string;
  badgeClass: string;
  borderClass: string;
  textClass: string;
  dotClass: string;
}

export function isCollectedStatus(status: OrderStatus | string | null | undefined): boolean {
  return status === 'collected' || status === 'completed';
}

export function isHiddenFromStaffStatus(status: OrderStatus | string | null | undefined): boolean {
  return (
    status === 'payment_pending' ||
    status === 'expired' ||
    status === 'expired_refunded'
  );
}

export function isOrderActiveInKitchen(status: OrderStatus | string | null | undefined): boolean {
  return !isCollectedStatus(status) && !isHiddenFromStaffStatus(status);
}

export function isPendingOrderStatus(status: OrderStatus | string | null | undefined): boolean {
  return status === 'placed' || status === 'new';
}

export function getEffectiveItemStatus(
  item: Pick<OrderItemEntry, 'status'>,
  orderStatus: OrderStatus
): OrderItemStatus {
  if (item.status === 'new' || item.status === 'preparing' || item.status === 'ready') {
    return item.status;
  }
  if (orderStatus === 'ready' || isCollectedStatus(orderStatus)) {
    return 'ready';
  }
  if (orderStatus === 'preparing') {
    return 'preparing';
  }
  return 'new';
}

export function deriveOrderStatusFromItems(
  items: ReadonlyArray<Pick<OrderItemEntry, 'status'>>,
  currentStatus: OrderStatus
): OrderStatus {
  if (!items.length) return currentStatus;

  const statuses = items.map((item) => getEffectiveItemStatus(item, currentStatus));
  const readyCount = statuses.filter((s) => s === 'ready').length;
  const preparingCount = statuses.filter((s) => s === 'preparing').length;

  if (readyCount === items.length) {
    if (isCollectedStatus(currentStatus)) {
      return currentStatus;
    }
    return 'ready';
  }
  if (readyCount > 0) {
    return 'partially_ready';
  }
  if (preparingCount > 0) {
    return 'preparing';
  }
  return currentStatus === 'placed' ? 'placed' : 'new';
}

export function getOrderItemKey(item: Pick<OrderItemEntry, 'dishId' | 'name'>): string {
  const dishId = (item.dishId || '').trim();
  if (dishId) return `id:${dishId}`;
  return `name:${(item.name || '').trim().toLowerCase()}`;
}

export function isItemVisibleOnKds(params: {
  itemStatus: OrderItemStatus;
  itemReadyAt?: number | null;
  orderStatus: OrderStatus;
  orderReadyAt?: number | null;
  orderUpdatedAt?: number;
  nowMs: number;
}): boolean {
  const { itemStatus, itemReadyAt, orderStatus, orderReadyAt, orderUpdatedAt, nowMs } = params;
  if (isCollectedStatus(orderStatus) || isHiddenFromStaffStatus(orderStatus)) return false;
  if (itemStatus !== 'ready') return true;
  const readyTs = itemReadyAt || orderReadyAt || orderUpdatedAt || 0;
  if (!readyTs) return true;
  return nowMs - readyTs < AUTO_HIDE_GRACE_MS;
}

export function isOrderVisibleOnKds(order: OrderRecord, nowMs: number): boolean {
  if (isCollectedStatus(order.status) || isHiddenFromStaffStatus(order.status)) return false;
  if (order.status !== 'ready') return true;
  const readyTs = order.readyAt || order.updatedAt || 0;
  if (!readyTs) return true;
  return nowMs - readyTs < AUTO_HIDE_GRACE_MS;
}

export function isOrderVisibleOnCashierPickup(order: OrderRecord, nowMs: number): boolean {
  if (order.status === 'ready') return true;
  if (isCollectedStatus(order.status)) {
    const collectedTs = order.collectedAt || order.updatedAt || 0;
    if (!collectedTs) return false;
    return nowMs - collectedTs < AUTO_HIDE_GRACE_MS;
  }
  return false;
}

export function getGraceRemainingLabel(timestamp: number | null | undefined, nowMs: number): string {
  if (!timestamp) return '';
  const remainingMs = Math.max(0, AUTO_HIDE_GRACE_MS - Math.max(0, nowMs - timestamp));
  const totalSecs = Math.ceil(remainingMs / 1000);
  const mins = Math.floor(totalSecs / 60);
  const secs = totalSecs % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function getOrderTimeStyle(createdAt: number, nowMs: number): OrderTimeStyle {
  const safeCreated = Number.isFinite(createdAt) && createdAt > 0 ? createdAt : nowMs;
  const diffMs = Math.max(0, nowMs - safeCreated);
  const elapsedMinutes = diffMs / 60_000;
  const wholeMinutes = Math.floor(elapsedMinutes);
  const elapsedLabel = wholeMinutes < 1 ? '<1m' : `${wholeMinutes}m`;

  if (elapsedMinutes > 8) {
    return {
      urgency: 'red',
      elapsedMinutes,
      elapsedLabel,
      badgeClass: 'bg-red-100 text-red-800 border border-red-300',
      borderClass: 'border-l-4 border-l-red-500',
      textClass: 'text-red-700',
      dotClass: 'bg-red-500',
    };
  }

  if (elapsedMinutes > 5) {
    return {
      urgency: 'orange',
      elapsedMinutes,
      elapsedLabel,
      badgeClass: 'bg-orange-100 text-orange-800 border border-orange-300',
      borderClass: 'border-l-4 border-l-orange-500',
      textClass: 'text-orange-700',
      dotClass: 'bg-orange-500',
    };
  }

  return {
    urgency: 'green',
    elapsedMinutes,
    elapsedLabel,
    badgeClass: 'bg-emerald-100 text-emerald-800 border border-emerald-300',
    borderClass: 'border-l-4 border-l-emerald-500',
    textClass: 'text-emerald-700',
    dotClass: 'bg-emerald-500',
  };
}

export function getOrderStatusLabel(status: OrderStatus): string {
  switch (status) {
    case 'payment_pending':
      return 'Awaiting Payment';
    case 'placed':
    case 'new':
      return 'Pending';
    case 'preparing':
      return 'Preparing';
    case 'partially_ready':
      return 'Partially Ready';
    case 'ready':
      return 'Ready';
    case 'collected':
    case 'completed':
      return 'Collected';
    case 'expired':
      return 'Expired';
    case 'expired_refunded':
      return 'Expired (Refunded)';
    default:
      return status;
  }
}

export function getOrderStatusBadgeClass(status: OrderStatus): string {
  switch (status) {
    case 'ready':
      return 'bg-emerald-50 text-emerald-700 border border-emerald-200';
    case 'partially_ready':
      return 'bg-amber-50 text-amber-800 border border-amber-300';
    case 'preparing':
      return 'bg-blue-50 text-blue-700 border border-blue-200';
    case 'payment_pending':
      return 'bg-amber-50 text-amber-800 border border-amber-300';
    case 'expired':
    case 'expired_refunded':
      return 'bg-red-50 text-red-700 border border-red-200';
    case 'collected':
    case 'completed':
      return 'bg-surface-container-low text-secondary border border-outline-variant';
    case 'placed':
    case 'new':
    default:
      return 'bg-primary-tint text-primary border border-primary/20';
  }
}

export interface ItemWiseOrderEntry {
  orderId: string;
  orderNumber: string;
  customerFirstName: string;
  placedByName: string;
  createdAt: number;
  readyAt: number | null;
  note: string;
  itemIndex: number;
  dishId: string;
  name: string;
  quantity: number;
  isVeg: boolean;
  status: OrderItemStatus;
  orderStatus: OrderStatus;
  fifoPosition: number;
  isNextFifo: boolean;
  startBlockedByOrderNumber: string | null;
  readyBlockedByOrderNumber: string | null;
}

export interface ItemWiseGroup {
  key: string;
  dishId: string;
  name: string;
  isVeg: boolean;
  totalQty: number;
  pendingQty: number;
  readyQty: number;
  oldestPendingAt: number;
  entries: ItemWiseOrderEntry[];
  pendingEntries: ItemWiseOrderEntry[];
  readyEntries: ItemWiseOrderEntry[];
}

export function groupOrdersByItemFIFO(
  orders: ReadonlyArray<OrderRecord>,
  nowMs?: number
): ItemWiseGroup[] {
  const activeOrders = orders.filter(
    (o) => !isCollectedStatus(o.status) && !isHiddenFromStaffStatus(o.status)
  );

  const map = new Map<
    string,
    {
      key: string;
      dishId: string;
      name: string;
      isVeg: boolean;
      rawEntries: Array<
        Omit<
          ItemWiseOrderEntry,
          'fifoPosition' | 'isNextFifo' | 'startBlockedByOrderNumber' | 'readyBlockedByOrderNumber'
        >
      >;
    }
  >();

  for (const order of activeOrders) {
    order.items.forEach((item, itemIndex) => {
      const status = getEffectiveItemStatus(item, order.status);
      const itemReadyAt = item.readyAt ?? (status === 'ready' ? order.readyAt ?? order.updatedAt : null);

      // Apply 5-minute auto-hide on Ready items when nowMs is provided (KDS mode)
      if (
        nowMs !== undefined &&
        !isItemVisibleOnKds({
          itemStatus: status,
          itemReadyAt,
          orderStatus: order.status,
          orderReadyAt: order.readyAt,
          orderUpdatedAt: order.updatedAt,
          nowMs,
        })
      ) {
        return;
      }

      const key = getOrderItemKey(item);
      let group = map.get(key);
      if (!group) {
        group = {
          key,
          dishId: item.dishId || '',
          name: item.name,
          isVeg: Boolean(item.isVeg ?? true),
          rawEntries: [],
        };
        map.set(key, group);
      }
      group.rawEntries.push({
        orderId: order.id,
        orderNumber: order.orderNumber || order.id.slice(0, 6).toUpperCase(),
        customerFirstName: order.customerFirstName,
        placedByName: order.placedByName || order.customerFirstName || '',
        createdAt: order.createdAt,
        readyAt: itemReadyAt ?? null,
        note: order.note || '',
        itemIndex,
        dishId: item.dishId || '',
        name: item.name,
        quantity: item.quantity,
        isVeg: Boolean(item.isVeg ?? true),
        status,
        orderStatus: order.status,
      });
    });
  }

  const groups: ItemWiseGroup[] = [];

  map.forEach((group) => {
    // Strictly sort by original order placement timestamp ASC (FIFO under the hood)
    const sorted = [...group.rawEntries].sort((a, b) => {
      if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
      if (a.orderId !== b.orderId) return a.orderId.localeCompare(b.orderId);
      return a.itemIndex - b.itemIndex;
    });

    const firstUnstartedIdx = sorted.findIndex((e) => e.status === 'new');
    const firstNotReadyIdx = sorted.findIndex((e) => e.status !== 'ready');

    let totalQty = 0;
    let pendingQty = 0;
    let readyQty = 0;
    let oldestPendingAt = Number.POSITIVE_INFINITY;

    const entries: ItemWiseOrderEntry[] = sorted.map((entry, idx) => {
      totalQty += entry.quantity;
      if (entry.status === 'ready') {
        readyQty += entry.quantity;
      } else {
        pendingQty += entry.quantity;
        if (entry.createdAt < oldestPendingAt) {
          oldestPendingAt = entry.createdAt;
        }
      }

      const startBlockedByOrderNumber =
        entry.status === 'new' && firstUnstartedIdx !== -1 && idx > firstUnstartedIdx
          ? sorted[firstUnstartedIdx].orderNumber
          : null;

      const readyBlockedByOrderNumber =
        entry.status !== 'ready' && firstNotReadyIdx !== -1 && idx > firstNotReadyIdx
          ? sorted[firstNotReadyIdx].orderNumber
          : null;

      return {
        ...entry,
        fifoPosition: idx + 1,
        isNextFifo: idx === firstNotReadyIdx,
        startBlockedByOrderNumber,
        readyBlockedByOrderNumber,
      };
    });

    const pendingEntries = entries.filter((e) => e.status !== 'ready');
    const readyEntries = entries
      .filter((e) => e.status === 'ready')
      .sort((a, b) => (b.readyAt || 0) - (a.readyAt || 0));

    groups.push({
      key: group.key,
      dishId: group.dishId,
      name: group.name,
      isVeg: group.isVeg,
      totalQty,
      pendingQty,
      readyQty,
      oldestPendingAt:
        oldestPendingAt === Number.POSITIVE_INFINITY
          ? entries[0]?.createdAt ?? 0
          : oldestPendingAt,
      entries,
      pendingEntries,
      readyEntries,
    });
  });

  // Active groups with pending orders first, ordered oldest-first; recently-ready-only groups last
  return groups.sort((a, b) => {
    const aHasPending = a.pendingQty > 0;
    const bHasPending = b.pendingQty > 0;
    if (aHasPending !== bHasPending) return aHasPending ? -1 : 1;
    if (a.oldestPendingAt !== b.oldestPendingAt) return a.oldestPendingAt - b.oldestPendingAt;
    return a.name.localeCompare(b.name);
  });
}

export function findBlockingFifoOrder(params: {
  allActiveOrders: ReadonlyArray<OrderRecord>;
  targetOrderId: string;
  targetCreatedAt: number;
  targetItemKey: string;
  mode: 'start' | 'ready';
}): { orderId: string; orderNumber: string } | null {
  const { allActiveOrders, targetOrderId, targetCreatedAt, targetItemKey, mode } = params;

  const earlierMatches: Array<{ orderId: string; orderNumber: string; createdAt: number }> = [];

  for (const order of allActiveOrders) {
    if (isCollectedStatus(order.status) || isHiddenFromStaffStatus(order.status)) continue;
    if (order.id === targetOrderId) continue;

    const isEarlier =
      order.createdAt < targetCreatedAt ||
      (order.createdAt === targetCreatedAt && order.id.localeCompare(targetOrderId) < 0);
    if (!isEarlier) continue;

    for (const item of order.items) {
      if (getOrderItemKey(item) !== targetItemKey) continue;
      const eff = getEffectiveItemStatus(item, order.status);
      const blocks = mode === 'start' ? eff === 'new' : eff !== 'ready';
      if (blocks) {
        earlierMatches.push({
          orderId: order.id,
          orderNumber: order.orderNumber || order.id.slice(0, 6).toUpperCase(),
          createdAt: order.createdAt,
        });
        break;
      }
    }
  }

  if (earlierMatches.length === 0) return null;
  earlierMatches.sort((a, b) => {
    if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
    return a.orderId.localeCompare(b.orderId);
  });
  return { orderId: earlierMatches[0].orderId, orderNumber: earlierMatches[0].orderNumber };
}
