import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireStaffSession } from '@/lib/auth-server';
import {
  deriveOrderStatusFromItems,
  findBlockingFifoOrder,
  getEffectiveItemStatus,
  getOrderItemKey,
  isCollectedStatus,
} from '@/lib/orders';
import { canCompleteOrder } from '@/lib/roles';
import type {
  OrderActionEntry,
  OrderItemEntry,
  OrderItemStatus,
  OrderRecord,
  OrderStatus,
} from '@/lib/types';

export const runtime = 'nodejs';

const orderActionSchema = z.object({
  action: z.enum([
    'start',
    'ready',
    'collect',
    'complete',
    'undo',
    'edit',
    'item_start',
    'item_ready',
    'item_undo',
  ]),
  note: z.string().trim().max(160).optional(),
  itemIndex: z.coerce.number().int().min(0).max(50).optional(),
  dishId: z.string().trim().max(120).optional(),
});

class ActionHttpError extends Error {
  status: number;
  code?: string;
  blockingOrderNumber?: string;

  constructor(
    message: string,
    status: number,
    options?: { code?: string; blockingOrderNumber?: string }
  ) {
    super(message);
    this.status = status;
    this.code = options?.code;
    this.blockingOrderNumber = options?.blockingOrderNumber;
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: { id: string } }
) {
  try {
    const auth = await requireStaffSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    const raw = await request.json().catch(() => null);
    const parsed = orderActionSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid order action.' }, { status: 400 });
    }

    const { action, note, itemIndex, dishId } = parsed.data;

    if ((action === 'collect' || action === 'complete') && !canCompleteOrder(session.role)) {
      return NextResponse.json(
        { error: 'Only Cashier, Owner, or All-in-One role can mark orders collected.' },
        { status: 403 }
      );
    }

    const orderId = context.params.id?.trim();
    if (!orderId) {
      return NextResponse.json({ error: 'Order ID required.' }, { status: 400 });
    }

    const isItemAction =
      action === 'item_start' || action === 'item_ready' || action === 'item_undo';
    if (isItemAction && itemIndex === undefined) {
      return NextResponse.json(
        { error: 'Item index is required for item-level actions.' },
        { status: 400 }
      );
    }

    const db = getAdminDb();
    const orderRef = db.collection('orders').doc(orderId);

    const result = await db.runTransaction(async (tx) => {
      const snap = await tx.get(orderRef);
      if (!snap.exists || String(snap.data()?.truckId || '') !== session.truckId) {
        throw new ActionHttpError('Order not found.', 404);
      }

      const d = snap.data()!;
      const currentStatus = (d.status as OrderStatus) || 'new';
      const createdAt = Number(d.createdAt || 0);
      const existingReadyAt = typeof d.readyAt === 'number' ? d.readyAt : null;
      const existingCollectedAt = typeof d.collectedAt === 'number' ? d.collectedAt : null;
      const existingNotifiedAt =
        typeof d.customerNotifiedAt === 'number' ? d.customerNotifiedAt : null;
      const now = Date.now();
      const rawItems = Array.isArray(d.items) ? (d.items as OrderItemEntry[]) : [];
      const items: OrderItemEntry[] = rawItems.map((it) => ({
        ...it,
        status: getEffectiveItemStatus(it, currentStatus),
      }));

      const prevLog = Array.isArray(d.actionLog)
        ? (d.actionLog as OrderActionEntry[])
        : [];

      // Individual item preparation actions (first-in, first-out enforced under the hood)
      if (isItemAction) {
        if (isCollectedStatus(currentStatus)) {
          throw new ActionHttpError('Cannot update items on a collected order.', 409);
        }

        if (itemIndex === undefined || itemIndex < 0 || itemIndex >= items.length) {
          throw new ActionHttpError('Order item not found.', 404);
        }

        const targetItem = items[itemIndex];
        if (dishId && targetItem.dishId && targetItem.dishId !== dishId) {
          throw new ActionHttpError('Order item mismatch. Please refresh.', 409);
        }

        const currentItemStatus: OrderItemStatus = getEffectiveItemStatus(
          targetItem,
          currentStatus
        );

        let nextItemStatus: OrderItemStatus = currentItemStatus;

        if (action === 'item_start') {
          if (currentItemStatus === 'preparing' || currentItemStatus === 'ready') {
            return {
              ok: true,
              alreadyInState: true,
              status: currentStatus,
              items,
              readyAt: existingReadyAt,
              collectedAt: existingCollectedAt,
              customerNotifiedAt: existingNotifiedAt,
              lastActionByName: d.lastActionByName,
              lastActionByRole: d.lastActionByRole,
              note: d.note ?? '',
            };
          }
          nextItemStatus = 'preparing';
        } else if (action === 'item_ready') {
          if (currentItemStatus === 'ready') {
            return {
              ok: true,
              alreadyInState: true,
              status: currentStatus,
              items,
              readyAt: existingReadyAt,
              collectedAt: existingCollectedAt,
              customerNotifiedAt: existingNotifiedAt,
              lastActionByName: d.lastActionByName,
              lastActionByRole: d.lastActionByRole,
              note: d.note ?? '',
            };
          }
          nextItemStatus = 'ready';
        } else if (action === 'item_undo') {
          // Undo from Ready reverts directly to Pending ('new') for simple single-button KDS workflow
          if (currentItemStatus === 'ready') nextItemStatus = 'new';
          else if (currentItemStatus === 'preparing') nextItemStatus = 'new';
          else nextItemStatus = 'new';
        }

        // Enforce first-in, first-out queue order under the hood
        if (action === 'item_start' || action === 'item_ready') {
          const allOrdersSnap = await tx.get(
            db.collection('orders').where('truckId', '==', session.truckId)
          );
          const allActiveOrders: OrderRecord[] = allOrdersSnap.docs.map((doc) => {
            const od = doc.data();
            const oStatus = (od.status as OrderStatus) || 'new';
            return {
              id: doc.id,
              orderNumber: String(od.orderNumber || doc.id.slice(0, 6)),
              truckId: String(od.truckId || session.truckId),
              truckCode: String(od.truckCode || ''),
              truckName: String(od.truckName || ''),
              customerId: null,
              customerFirstName: String(od.customerFirstName || 'Guest'),
              items: Array.isArray(od.items) ? (od.items as OrderItemEntry[]) : [],
              total: Number(od.total || 0),
              status: oStatus,
              note: typeof od.note === 'string' ? od.note : '',
              createdAt: Number(od.createdAt || 0),
              updatedAt: Number(od.updatedAt || 0),
            };
          });

          const blocking = findBlockingFifoOrder({
            allActiveOrders,
            targetOrderId: orderId,
            targetCreatedAt: createdAt,
            targetItemKey: getOrderItemKey(targetItem),
            mode: action === 'item_start' ? 'start' : 'ready',
          });

          if (blocking) {
            const verb = action === 'item_start' ? 'start' : 'mark ready';
            throw new ActionHttpError(
              `Please ${verb} ${targetItem.name} for Order ${blocking.orderNumber} first.`,
              409,
              { code: 'queue_blocked', blockingOrderNumber: blocking.orderNumber }
            );
          }
        }

        items[itemIndex] = {
          ...targetItem,
          status: nextItemStatus,
          startedAt:
            nextItemStatus === 'preparing'
              ? targetItem.startedAt || now
              : nextItemStatus === 'new'
              ? null
              : targetItem.startedAt || now,
          readyAt: nextItemStatus === 'ready' ? now : null,
          updatedByName: session.name,
          updatedByRole: session.role,
        };

        const nextOrderStatus = deriveOrderStatusFromItems(items, currentStatus);
        const becameReady = nextOrderStatus === 'ready' && currentStatus !== 'ready';
        const leftReady = nextOrderStatus !== 'ready' && currentStatus === 'ready';

        const nextReadyAt = becameReady
          ? now
          : leftReady
          ? null
          : existingReadyAt;
        const nextNotifiedAt = becameReady
          ? now
          : leftReady
          ? null
          : existingNotifiedAt;

        const entry: OrderActionEntry = {
          action,
          fromStatus: currentItemStatus,
          toStatus: nextItemStatus,
          itemIndex,
          itemName: targetItem.name,
          performedByUserId: session.userId,
          performedByName: session.name,
          performedByRole: session.role,
          at: now,
        };

        tx.update(orderRef, {
          items,
          status: nextOrderStatus,
          readyAt: nextReadyAt,
          customerNotifiedAt: nextNotifiedAt,
          updatedAt: now,
          lastActionByName: session.name,
          lastActionByRole: session.role,
          actionLog: [...prevLog.slice(-29), entry],
        });

        return {
          ok: true,
          status: nextOrderStatus,
          items,
          readyAt: nextReadyAt,
          collectedAt: existingCollectedAt,
          customerNotifiedAt: nextNotifiedAt,
          lastActionByName: session.name,
          lastActionByRole: session.role,
          note: d.note ?? '',
        };
      }

      // Whole-order actions
      let nextStatus: OrderStatus = currentStatus;
      let nextItems = items;
      let nextReadyAt = existingReadyAt;
      let nextCollectedAt = existingCollectedAt;
      let nextNotifiedAt = existingNotifiedAt;

      if (action === 'start') {
        if (isCollectedStatus(currentStatus)) {
          throw new ActionHttpError('Cannot start a collected order.', 409);
        }
        if (currentStatus === 'ready') {
          return {
            ok: true,
            alreadyInState: true,
            status: currentStatus,
            items,
            readyAt: existingReadyAt,
            collectedAt: existingCollectedAt,
            customerNotifiedAt: existingNotifiedAt,
            lastActionByName: d.lastActionByName,
            lastActionByRole: d.lastActionByRole,
            note: d.note ?? '',
          };
        }
        nextItems = items.map((item) => {
          const eff = getEffectiveItemStatus(item, currentStatus);
          if (eff === 'new') {
            return {
              ...item,
              status: 'preparing' as const,
              startedAt: item.startedAt || now,
              updatedByName: session.name,
              updatedByRole: session.role,
            };
          }
          return item;
        });
        nextStatus = deriveOrderStatusFromItems(nextItems, currentStatus);
      } else if (action === 'ready') {
        if (currentStatus === 'ready' || isCollectedStatus(currentStatus)) {
          return {
            ok: true,
            alreadyInState: true,
            status: currentStatus,
            items,
            readyAt: existingReadyAt,
            collectedAt: existingCollectedAt,
            customerNotifiedAt: existingNotifiedAt,
            lastActionByName: d.lastActionByName,
            lastActionByRole: d.lastActionByRole,
            note: d.note ?? '',
          };
        }
        nextItems = items.map((item) => ({
          ...item,
          status: 'ready' as const,
          startedAt: item.startedAt || now,
          readyAt: item.readyAt || now,
          updatedByName: session.name,
          updatedByRole: session.role,
        }));
        nextStatus = 'ready';
        nextReadyAt = now;
        nextNotifiedAt = now;
      } else if (action === 'collect' || action === 'complete') {
        if (isCollectedStatus(currentStatus)) {
          return {
            ok: true,
            alreadyInState: true,
            status: currentStatus,
            items,
            readyAt: existingReadyAt,
            collectedAt: existingCollectedAt,
            customerNotifiedAt: existingNotifiedAt,
            lastActionByName: d.lastActionByName,
            lastActionByRole: d.lastActionByRole,
            note: d.note ?? '',
          };
        }
        if (currentStatus !== 'ready') {
          throw new ActionHttpError(
            'Mark all items ready before marking the order collected.',
            409
          );
        }
        nextStatus = 'collected';
        nextCollectedAt = now;
      } else if (action === 'undo') {
        if (isCollectedStatus(currentStatus)) {
          // Cashier Undo on recently Collected order restores it to Ready
          nextStatus = 'ready';
          nextCollectedAt = null;
        } else if (currentStatus === 'ready' || currentStatus === 'partially_ready') {
          // Cook Undo on Ready order restores items to Pending ('new')
          nextItems = items.map((item) => ({
            ...item,
            status: 'new' as const,
            startedAt: null,
            readyAt: null,
            updatedByName: session.name,
            updatedByRole: session.role,
          }));
          nextStatus = 'new';
          nextReadyAt = null;
          nextNotifiedAt = null;
        } else if (currentStatus === 'preparing') {
          nextItems = items.map((item) => ({
            ...item,
            status: 'new' as const,
            startedAt: null,
            readyAt: null,
            updatedByName: session.name,
            updatedByRole: session.role,
          }));
          nextStatus = 'new';
          nextReadyAt = null;
          nextNotifiedAt = null;
        } else {
          nextStatus = 'new';
        }
      }

      const entry: OrderActionEntry = {
        action,
        fromStatus: currentStatus,
        toStatus: nextStatus,
        performedByUserId: session.userId,
        performedByName: session.name,
        performedByRole: session.role,
        at: now,
      };

      const updates: Record<string, unknown> = {
        items: nextItems,
        status: nextStatus,
        readyAt: nextReadyAt,
        collectedAt: nextCollectedAt,
        customerNotifiedAt: nextNotifiedAt,
        updatedAt: now,
        lastActionByName: session.name,
        lastActionByRole: session.role,
        actionLog: [...prevLog.slice(-29), entry],
      };
      if (note !== undefined) {
        updates.note = note;
      }

      tx.update(orderRef, updates);

      return {
        ok: true,
        status: nextStatus,
        items: nextItems,
        readyAt: nextReadyAt,
        collectedAt: nextCollectedAt,
        customerNotifiedAt: nextNotifiedAt,
        lastActionByName: session.name,
        lastActionByRole: session.role,
        note: note !== undefined ? note : (d.note ?? ''),
      };
    });

    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof ActionHttpError) {
      return NextResponse.json(
        {
          error: err.message,
          ...(err.code ? { code: err.code } : {}),
          ...(err.blockingOrderNumber
            ? { blockingOrderNumber: err.blockingOrderNumber }
            : {}),
        },
        { status: err.status }
      );
    }
    console.error('[StaffOrders] PATCH error:', err);
    return NextResponse.json({ error: 'Unable to update order.' }, { status: 500 });
  }
}
