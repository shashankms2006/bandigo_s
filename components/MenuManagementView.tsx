'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Icon } from '@/components/Icon';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { StaffIdleGuard } from '@/components/StaffIdleGuard';
import { StaffNavTabs } from '@/components/StaffNavTabs';
import { openCashfreeUpiCheckout } from '@/lib/cashfree-checkout';
import { showOrderToast } from '@/components/OrderStatusToast';
import { useI18n } from '@/lib/i18n';
import {
  canAddMenuItem,
  canCreateStaffOrder,
  canEditMenuItem,
  canRemoveMenuItem,
  isStaffRole,
} from '@/lib/roles';
import type { MenuItemRecord, StaffRole } from '@/lib/types';

const CASHIER_MENU_IDLE_SECONDS = 180;

interface AiDraft {
  description: string;
  isVeg: boolean;
  tags: string[];
}

interface ImportedDishDraft {
  name: string;
  price: number;
  description: string;
  isVeg: boolean;
  tags: string[];
  aiDescription: boolean;
}

function parseManualMenuLines(raw: string): ImportedDishDraft[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const parsed: ImportedDishDraft[] = [];
  for (const line of lines) {
    const match = line.match(/^(.+?)\s*(?:[-–:|]|₹|Rs\.?)\s*(\d+(?:\.\d{1,2})?)\s*$/i);
    if (match) {
      const name = match[1].trim().slice(0, 80);
      const price = Math.max(1, Math.round(Number(match[2]) || 50));
      const lower = name.toLowerCase();
      const isVeg = !/\b(chicken|mutton|egg|fish|prawn|keema|omelette)\b/.test(lower);
      if (name.length >= 2) {
        parsed.push({
          name,
          price,
          description: '',
          isVeg,
          tags: [],
          aiDescription: false,
        });
      }
    } else if (line.length >= 2) {
      const lower = line.toLowerCase();
      const isVeg = !/\b(chicken|mutton|egg|fish|prawn|keema|omelette)\b/.test(lower);
      parsed.push({
        name: line.slice(0, 80),
        price: 60,
        description: '',
        isVeg,
        tags: [],
        aiDescription: false,
      });
    }
    if (parsed.length >= 30) break;
  }
  return parsed;
}

interface MenuManagementViewProps {
  station: 'owner' | 'counter' | 'kitchen';
  autoReturnToOrders?: boolean;
}

export function MenuManagementView({
  station,
  autoReturnToOrders = false,
}: MenuManagementViewProps) {
  const router = useRouter();
  const { t } = useI18n();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const menuBoardInputRef = useRef<HTMLInputElement | null>(null);

  const fallbackRole: StaffRole =
    station === 'counter' ? 'cashier' : station === 'kitchen' ? 'cook' : 'owner';
  const [role, setRole] = useState<StaffRole>(fallbackRole);
  const [roleLoaded, setRoleLoaded] = useState(false);
  const [staffName, setStaffName] = useState('');
  const [truckName, setTruckName] = useState('');
  const [truckCode, setTruckCode] = useState('');
  const [truckIsOnline, setTruckIsOnline] = useState<boolean>(true);
  const [signingOut, setSigningOut] = useState(false);

  const [items, setItems] = useState<MenuItemRecord[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // Ready Menu Scanner / Manual Bulk Import state (Owner / All-in-One only)
  const [scanningBoard, setScanningBoard] = useState(false);
  const [manualText, setManualText] = useState('');
  const [importedDrafts, setImportedDrafts] = useState<ImportedDishDraft[]>([]);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);
  const [publishingBulk, setPublishingBulk] = useState(false);

  // Single dish add form state (Owner / All-in-One only)
  const [dishName, setDishName] = useState('');
  const [price, setPrice] = useState('');
  const [description, setDescription] = useState('');
  const [isVeg, setIsVeg] = useState(true);
  const [tagsText, setTagsText] = useState('');
  const [aiDraft, setAiDraft] = useState<AiDraft | null>(null);
  const [aiDescriptionUsed, setAiDescriptionUsed] = useState(false);
  const [writingAi, setWritingAi] = useState(false);
  const [aiTextError, setAiTextError] = useState<string | null>(null);
  const [imageId, setImageId] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageAiGenerated, setImageAiGenerated] = useState(false);
  const [generatingPhoto, setGeneratingPhoto] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [savingDish, setSavingDish] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Edit / Availability / Delete state
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [editingItem, setEditingItem] = useState<MenuItemRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editIsVeg, setEditIsVeg] = useState(true);
  const [editTagsText, setEditTagsText] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Cashier / Owner / All-in-One counter order cart state
  const [cart, setCart] = useState<Record<string, number>>({});
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [orderNote, setOrderNote] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'upi'>('cash');
  const [readyCount, setReadyCount] = useState(0);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [placedOrderNumber, setPlacedOrderNumber] = useState<string | null>(null);

  // 180s inactivity auto-return state (for Cashier on Menu page)
  const lastActivityRef = useRef<number>(Date.now());
  const [secondsRemaining, setSecondsRemaining] = useState<number>(CASHIER_MENU_IDLE_SECONDS);
  const checkoutActiveRef = useRef<boolean>(false);
  checkoutActiveRef.current = checkoutOpen || placingOrder;

  const canAdd = roleLoaded && canAddMenuItem(role);
  const canRemove = roleLoaded && canRemoveMenuItem(role);
  const canEdit = roleLoaded && canEditMenuItem(role);
  const canOrder = roleLoaded && canCreateStaffOrder(role);
  const shouldAutoReturn = autoReturnToOrders && role === 'cashier';

  const loadData = useCallback(async () => {
    try {
      const [statusRes, menuRes] = await Promise.all([
        fetch('/api/truck/status', { cache: 'no-store' }),
        fetch('/api/owner/menu', { cache: 'no-store' }),
      ]);
      if (statusRes.ok) {
        const s = await statusRes.json();
        setTruckName(String(s.name || ''));
        setTruckCode(String(s.truckCode || ''));
        if (typeof s.isOnline === 'boolean') {
          setTruckIsOnline(s.isOnline);
          if (!s.isOnline) {
            setCart({});
            setCheckoutOpen(false);
          }
        }
        setStaffName(String(s.user?.name || ''));
        if (typeof s.stats?.readyCount === 'number') {
          setReadyCount(s.stats.readyCount);
        }
        if (isStaffRole(s.user?.role)) {
          setRole(s.user.role);
        }
        setRoleLoaded(true);
      }
      if (menuRes.ok) {
        const data = await menuRes.json();
        if (Array.isArray(data.items)) {
          const nextItems = data.items as MenuItemRecord[];
          setItems(nextItems);
          // Automatically prune any cart items that became unavailable on another device
          setCart((prev) => {
            const availIds = new Set(
              nextItems.filter((it) => it.isAvailable !== false).map((it) => it.id)
            );
            let changed = false;
            const copy = { ...prev };
            for (const key of Object.keys(copy)) {
              if (!availIds.has(key)) {
                delete copy[key];
                changed = true;
              }
            }
            return changed ? copy : prev;
          });
        }
      }
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadData();
      }
    }, 10_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        void loadData();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [loadData]);

  // 180-second inactivity auto-return to /counter (Cashier only, paused during checkout/payment)
  useEffect(() => {
    if (!shouldAutoReturn) return;

    lastActivityRef.current = Date.now();
    setSecondsRemaining(CASHIER_MENU_IDLE_SECONDS);

    const resetTimer = () => {
      lastActivityRef.current = Date.now();
    };

    const events = [
      'mousemove',
      'mousedown',
      'keydown',
      'touchstart',
      'scroll',
      'click',
      'input',
      'focus',
    ];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));

    const interval = window.setInterval(() => {
      if (checkoutActiveRef.current) {
        // Never interrupt an active checkout/payment transaction; keep resetting while active
        lastActivityRef.current = Date.now();
        setSecondsRemaining(CASHIER_MENU_IDLE_SECONDS);
        return;
      }
      const elapsedSecs = Math.floor((Date.now() - lastActivityRef.current) / 1000);
      const remaining = Math.max(0, CASHIER_MENU_IDLE_SECONDS - elapsedSecs);
      setSecondsRemaining(remaining);
      if (remaining === 0) {
        router.replace('/counter');
      }
    }, 1000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
      window.clearInterval(interval);
    };
  }, [shouldAutoReturn, router]);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      window.sessionStorage.removeItem('bandigo_staff_idle_locked');
    } catch {
      // Ignore
    }
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    router.replace('/login?choose=1');
  };

  // Menu creation handlers (Owner / All-in-One)
  const handleMenuBoardUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setScanningBoard(true);
    setImportError(null);
    setImportSuccess(null);

    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/ai/menu-from-image', {
        method: 'POST',
        body: form,
      });
      const data = await res.json();
      if (!res.ok) {
        setImportError(
          data.error ||
            'Could not extract items from that photo. You can type or paste lines below.'
        );
        return;
      }
      if (Array.isArray(data.items)) {
        setImportedDrafts(
          data.items.map((item: ImportedDishDraft) => ({
            name: String(item.name || ''),
            price: Number(item.price || 50),
            description: String(item.description || ''),
            isVeg: Boolean(item.isVeg ?? true),
            tags: Array.isArray(item.tags) ? item.tags.map(String) : [],
            aiDescription: true,
          }))
        );
      }
    } catch {
      setImportError(t('errors.network'));
    } finally {
      setScanningBoard(false);
      if (menuBoardInputRef.current) menuBoardInputRef.current.value = '';
    }
  };

  const handleParseManualLines = () => {
    setImportError(null);
    setImportSuccess(null);
    const parsed = parseManualMenuLines(manualText);
    if (parsed.length === 0) {
      setImportError('Type at least one item like "Masala Dosa - 70".');
      return;
    }
    setImportedDrafts(parsed);
  };

  const handlePublishImportedBulk = async () => {
    if (importedDrafts.length === 0 || publishingBulk) return;
    setPublishingBulk(true);
    setImportError(null);
    setImportSuccess(null);

    try {
      const res = await fetch('/api/owner/menu/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: importedDrafts }),
      });
      const data = await res.json();
      if (!res.ok) {
        setImportError(data.error || 'Could not save imported dishes.');
        return;
      }
      if (Array.isArray(data.items)) {
        setItems((prev) => [...(data.items as MenuItemRecord[]), ...prev]);
      }
      setImportedDrafts([]);
      setManualText('');
      setImportSuccess(
        data.warning ||
          `Added ${data.count || importedDrafts.length} dishes to your live menu!`
      );
    } catch {
      setImportError(t('errors.network'));
    } finally {
      setPublishingBulk(false);
    }
  };

  const handleWriteWithAi = async () => {
    if (dishName.trim().length < 2 || writingAi) return;
    setWritingAi(true);
    setAiTextError(null);
    try {
      const res = await fetch('/api/ai/menu-writer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dishName: dishName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAiTextError(data.error || 'Could not generate description right now.');
        return;
      }
      setAiDraft({
        description: String(data.description || ''),
        isVeg: Boolean(data.isVeg ?? true),
        tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
      });
    } catch {
      setAiTextError(t('errors.network'));
    } finally {
      setWritingAi(false);
    }
  };

  const handleAcceptAiDraft = () => {
    if (!aiDraft) return;
    setDescription(aiDraft.description);
    setIsVeg(aiDraft.isVeg);
    setTagsText(aiDraft.tags.join(', '));
    setAiDescriptionUsed(true);
    setAiDraft(null);
  };

  const handleGeneratePhoto = async () => {
    if (dishName.trim().length < 2 || generatingPhoto) return;
    setGeneratingPhoto(true);
    setPhotoError(null);
    try {
      const res = await fetch('/api/ai/dish-photo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dishName: dishName.trim(),
          description: description.trim() || aiDraft?.description || '',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPhotoError(
          data.error ||
            'Image generation needs a paid Gemini plan. Upload a photo instead.'
        );
        return;
      }
      setImageId(String(data.imageId));
      setImageUrl(String(data.imageUrl));
      setImageAiGenerated(true);
    } catch {
      setPhotoError(t('errors.network'));
    } finally {
      setGeneratingPhoto(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    setPhotoError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/menu-images/upload', {
        method: 'POST',
        body: form,
      });
      const data = await res.json();
      if (!res.ok) {
        setPhotoError(data.error || 'Could not upload photo.');
        return;
      }
      setImageId(String(data.imageId));
      setImageUrl(String(data.imageUrl));
      setImageAiGenerated(false);
    } catch {
      setPhotoError(t('errors.network'));
    } finally {
      setUploadingPhoto(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handlePublishDish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingDish) return;

    setSaveError(null);
    setSaveMessage(null);

    const parsedPrice = Number(price);
    if (dishName.trim().length < 2 || !Number.isFinite(parsedPrice) || parsedPrice < 1) {
      setSaveError('Enter a dish name and a valid price (₹1 or more).');
      return;
    }

    setSavingDish(true);
    try {
      const tags = tagsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 6);

      const res = await fetch('/api/owner/menu', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: dishName.trim(),
          description: description.trim(),
          price: parsedPrice,
          isVeg,
          tags,
          imageId,
          imageAiGenerated,
          aiDescription: aiDescriptionUsed,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSaveError(data.error || 'Could not save dish.');
        return;
      }

      if (data.item) {
        setItems((prev) => [data.item as MenuItemRecord, ...prev]);
      }

      setDishName('');
      setPrice('');
      setDescription('');
      setIsVeg(true);
      setTagsText('');
      setAiDraft(null);
      setAiDescriptionUsed(false);
      setImageId(null);
      setImageUrl(null);
      setImageAiGenerated(false);
      setPhotoError(null);
      setAiTextError(null);
      setSaveMessage(
        data.warning || 'Dish published with multi-language translations!'
      );
    } catch {
      setSaveError(t('errors.network'));
    } finally {
      setSavingDish(false);
    }
  };

  const handleDeleteDish = async (id: string) => {
    if (deletingId) return;
    setActionError(null);
    setDeletingId(id);
    try {
      const res = await fetch(`/api/owner/menu?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(String(data.error || 'Could not remove dish.'));
        return;
      }
      setItems((prev) => prev.filter((item) => item.id !== id));
      setCart((prev) => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
    } catch {
      setActionError(t('errors.network'));
    } finally {
      setDeletingId(null);
    }
  };

  const handleToggleAvailability = async (item: MenuItemRecord) => {
    if (togglingId) return;
    setActionError(null);
    setActionSuccess(null);
    setTogglingId(item.id);
    const nextAvailable = item.isAvailable === false;
    try {
      const res = await fetch(`/api/owner/menu/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isAvailable: nextAvailable }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(String(data.error || 'Could not update availability.'));
        return;
      }
      if (data.item) {
        const updated = data.item as MenuItemRecord;
        setItems((prev) => prev.map((it) => (it.id === item.id ? updated : it)));
        if (!updated.isAvailable) {
          setCart((prev) => {
            if (!prev[item.id]) return prev;
            const copy = { ...prev };
            delete copy[item.id];
            return copy;
          });
        }
        setActionSuccess(
          `${updated.name} marked ${updated.isAvailable ? 'Available' : 'Unavailable'}.`
        );
      }
    } catch {
      setActionError(t('errors.network'));
    } finally {
      setTogglingId(null);
    }
  };

  const openEditModal = (item: MenuItemRecord) => {
    setEditError(null);
    setEditingItem(item);
    setEditName(item.name);
    setEditPrice(String(item.price));
    setEditDescription(item.description || '');
    setEditIsVeg(item.isVeg);
    setEditTagsText(item.tags.join(', '));
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem || savingEdit) return;
    setEditError(null);

    const parsedPrice = Number(editPrice);
    if (editName.trim().length < 2 || !Number.isFinite(parsedPrice) || parsedPrice < 1) {
      setEditError('Enter a dish name and a valid price (₹1 or more).');
      return;
    }

    setSavingEdit(true);
    try {
      const tags = editTagsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 6);

      const res = await fetch(
        `/api/owner/menu/${encodeURIComponent(editingItem.id)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: editName.trim(),
            price: parsedPrice,
            description: editDescription.trim(),
            isVeg: editIsVeg,
            tags,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setEditError(String(data.error || 'Could not update dish.'));
        return;
      }
      if (data.item) {
        setItems((prev) =>
          prev.map((it) => (it.id === editingItem.id ? (data.item as MenuItemRecord) : it))
        );
      }
      setEditingItem(null);
      setActionSuccess('Dish details updated.');
    } catch {
      setEditError(t('errors.network'));
    } finally {
      setSavingEdit(false);
    }
  };

  // Counter order cart helpers
  const adjustCart = (item: MenuItemRecord, delta: number) => {
    if (delta > 0 && !truckIsOnline) {
      setActionError('Truck is closed. Adding items is disabled until the truck opens.');
      return;
    }
    if (delta > 0 && item.isAvailable === false) {
      setActionError(`"${item.name}" is currently unavailable.`);
      return;
    }
    setPlacedOrderNumber(null);
    setCheckoutError(null);
    setCart((prev) => {
      const nextQty = Math.max(0, Math.min(20, (prev[item.id] || 0) + delta));
      if (nextQty === 0) {
        const copy = { ...prev };
        delete copy[item.id];
        return copy;
      }
      return { ...prev, [item.id]: nextQty };
    });
  };

  const cartEntries = items
    .filter((item) => item.isAvailable !== false)
    .map((item) => ({ item, qty: cart[item.id] || 0 }))
    .filter((entry) => entry.qty > 0);
  const totalQty = cartEntries.reduce((sum, e) => sum + e.qty, 0);
  const totalPrice = cartEntries.reduce((sum, e) => sum + e.item.price * e.qty, 0);

  const submitCounterOrder = async (skipCustomerDetails = false) => {
    if (cartEntries.length === 0 || placingOrder) return;
    if (!truckIsOnline) {
      setCheckoutError('Truck is closed. Orders are disabled until the truck opens.');
      return;
    }
    if (!truckCode) {
      setCheckoutError('Truck details not loaded yet. Please wait and retry.');
      return;
    }

    setPlacingOrder(true);
    setCheckoutError(null);
    try {
      const itemsPayload = cartEntries.map((entry) => ({
        dishId: entry.item.id,
        quantity: entry.qty,
      }));

      if (paymentMethod === 'cash') {
        const res = await fetch('/api/orders/cash', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items: itemsPayload,
            ...(orderNote.trim() ? { note: orderNote.trim() } : {}),
            ...(skipCustomerDetails
              ? {}
              : {
                  customerName: customerName.trim() || undefined,
                  customerPhone: customerPhone.trim() || undefined,
                }),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setCheckoutError(String(data.error || 'Could not place cash order.'));
          await loadData();
          return;
        }
        setCart({});
        setOrderNote('');
        setCustomerName('');
        setCustomerPhone('');
        setPaymentMethod('cash');
        setCheckoutOpen(false);
        const orderNum = String(data.order?.orderNumber || 'OK');
        setPlacedOrderNumber(orderNum);
        setActionSuccess(
          t('ownerMenu.orderCreated', {
            number: orderNum,
          })
        );
        showOrderToast({
          kind: 'success',
          title: `Counter order ${orderNum} placed!`,
          subtitle: 'Cash order sent to kitchen.',
          durationMs: 3000,
        });
      } else {
        const res = await fetch('/api/orders/initiate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            truckCode,
            items: itemsPayload,
            ...(orderNote.trim() ? { note: orderNote.trim() } : {}),
            customerName: customerName.trim() || undefined,
            customerPhone: customerPhone.trim() || undefined,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setCheckoutError(String(data.error || 'Could not initiate UPI payment.'));
          await loadData();
          return;
        }
        setCart({});
        setOrderNote('');
        setCustomerName('');
        setCustomerPhone('');
        setCheckoutOpen(false);
        if (data.provider === 'cashfree' && typeof data.paymentSessionId === 'string' && data.paymentSessionId) {
          await openCashfreeUpiCheckout({
            paymentSessionId: data.paymentSessionId,
            redirectTarget: '_self',
            onError: (msg) => setActionError(msg),
          });
        } else if (typeof data.redirectUrl === 'string' && data.redirectUrl) {
          router.push(data.redirectUrl);
        } else {
          router.push('/counter');
        }
      }
    } catch {
      setCheckoutError(t('errors.network'));
    } finally {
      setPlacingOrder(false);
    }
  };

  const handlePlaceCounterOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitCounterOrder(false);
  };

  const backHref =
    role === 'cashier' ? '/counter' : role === 'cook' ? '/kitchen' : '/owner';
  const navActive = 'menu' as const;
  const pageSubtitle =
    role === 'cook'
      ? t('ownerMenu.cookSubtitle')
      : role === 'cashier'
      ? t('ownerMenu.cashierSubtitle')
      : t('ownerMenu.subtitle');

  const guardRole: StaffRole = role;
  const lockMode = station === 'kitchen' ? 'readonly' : 'block';

  return (
    <StaffIdleGuard
      role={guardRole}
      lockMode={lockMode}
      onUserSwitched={(u) => {
        setStaffName(u.name);
        setRole(u.role);
        void loadData();
      }}
    >
      {({ isReadOnlyLocked, guardAction, triggerLockNow }) => (
        <div className="min-h-[100dvh] bg-surface-container-low md:bg-warm-hero flex flex-col">
          {/* Top header */}
          <header className="w-full bg-white border-b border-outline-variant px-5 py-3 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3 min-w-0">
              <Link
                href={backHref}
                aria-label={t('common.back')}
                className="w-10 h-10 rounded-full bg-surface-container-low border border-outline-variant flex items-center justify-center text-on-surface hover:bg-white transition shrink-0"
              >
                <Icon name="arrow_back" className="text-[20px]" />
              </Link>
              <img
                src="/images/logo.png"
                alt="BandiGo Logo"
                className="w-9 h-9 rounded-[10px] object-cover shrink-0 hidden sm:block"
              />
              <div className="min-w-0">
                <p className="font-heading text-heading text-on-surface leading-tight truncate">
                  {truckName || t('common.brand')}
                </p>
                <p className="font-caption text-caption text-secondary truncate tabular-nums">
                  {truckCode ? `${truckCode} · ` : ''}
                  {t(`roles.${role}`)}
                  {staffName ? ` · ${staffName}` : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <LanguageSwitcher variant="light" />
              {!isReadOnlyLocked && (
                <button
                  type="button"
                  onClick={triggerLockNow}
                  aria-label={t('pin.lockBtn')}
                  className="min-h-[44px] px-3 rounded-full border border-outline-variant bg-white hover:bg-surface-container-low text-on-surface font-label-lg text-label flex items-center gap-1.5 transition"
                >
                  <Icon name="lock" className="text-[18px] text-secondary" />
                  <span className="hidden sm:inline">{t('pin.lockBtn')}</span>
                </button>
              )}
              <button
                type="button"
                disabled={signingOut}
                onClick={() => void handleSignOut()}
                className="min-h-[44px] px-4 rounded-full border border-outline-variant bg-white hover:bg-surface-container-low text-on-surface font-label-lg text-label flex items-center gap-1.5 transition"
              >
                <Icon name="logout" className="text-[18px] text-primary" />
                <span className="hidden sm:inline">{t('common.signOut')}</span>
              </button>
            </div>
          </header>

          <StaffNavTabs role={role} active={navActive} readyCount={readyCount} />

          <div
            className={`max-w-[900px] w-full mx-auto px-5 md:px-8 py-6 space-y-6 ${
              canOrder && totalQty > 0 ? 'pb-28' : ''
            }`}
          >
            {/* Title + Auto-return countdown warning */}
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div>
                <h1 className="font-display-sm text-display-sm text-on-surface">
                  {t('ownerMenu.title')}
                </h1>
                <p className="font-body text-label text-secondary mt-0.5">
                  {pageSubtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadData()}
                className="min-h-[42px] px-3.5 rounded-[12px] bg-white border border-outline-variant hover:bg-surface-container-low font-label text-label flex items-center gap-1.5 shrink-0"
              >
                <Icon name="refresh" className="text-[18px] text-primary" />
                <span>{t('staffDash.refreshOrders')}</span>
              </button>
            </div>

            {roleLoaded && !truckIsOnline && (
              <div
                role="alert"
                className="rounded-[12px] bg-red-50 border border-red-200 px-4 py-3 flex items-center gap-2 text-red-800 font-label text-label font-semibold"
              >
                <Icon name="storefront" className="text-[20px] shrink-0" />
                <span>Truck is closed — ordering and adding items to orders are disabled until the truck opens.</span>
              </div>
            )}

            {shouldAutoReturn && secondsRemaining <= 30 && !checkoutOpen && !placingOrder && (
              <div className="rounded-[12px] bg-amber-50 border border-amber-300 px-4 py-2.5 flex items-center gap-2 font-label text-label text-amber-900">
                <Icon name="schedule" className="text-[18px] text-amber-700 shrink-0" />
                <span>
                  {t('ownerMenu.autoReturnNotice', { seconds: secondsRemaining })}
                </span>
              </div>
            )}

            {placedOrderNumber && (
              <div className="rounded-[14px] bg-emerald-50 border border-emerald-300 p-4 flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2 text-emerald-900 font-heading text-body-lg font-bold">
                  <Icon name="check_circle" className="text-[22px] text-emerald-700" />
                  <span>{t('ownerMenu.orderCreated', { number: placedOrderNumber })}</span>
                </div>
                <Link
                  href="/counter"
                  className="min-h-[40px] px-4 rounded-[10px] bg-emerald-700 text-white font-label text-label font-semibold flex items-center gap-1.5 hover:bg-emerald-800 transition"
                >
                  <Icon name="receipt_long" className="text-[18px]" />
                  <span>{t('staffDash.navOrders')}</span>
                </Link>
              </div>
            )}

            {actionError && (
              <div
                role="alert"
                className="rounded-[12px] bg-error-tint border border-error/30 px-4 py-3 flex items-center justify-between gap-2 text-error font-label text-label"
              >
                <span>{actionError}</span>
                <button
                  type="button"
                  onClick={() => setActionError(null)}
                  className="shrink-0"
                  aria-label="Dismiss"
                >
                  <Icon name="close" className="text-[18px]" />
                </button>
              </div>
            )}

            {actionSuccess && !placedOrderNumber && (
              <div className="rounded-[12px] bg-emerald-50 border border-emerald-200 px-4 py-2.5 flex items-center justify-between gap-2 text-emerald-800 font-label text-label">
                <span>{actionSuccess}</span>
                <button
                  type="button"
                  onClick={() => setActionSuccess(null)}
                  className="shrink-0"
                  aria-label="Dismiss"
                >
                  <Icon name="close" className="text-[18px]" />
                </button>
              </div>
            )}

            {/* Owner / All-in-One ONLY: Ready Menu Import */}
            {canAdd && (
              <section className="bg-white rounded-[16px] shadow-ambient border border-outline-variant p-6 space-y-4">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="font-heading text-heading text-on-surface">
                        {t('ownerMenu.importTitle')}
                      </h2>
                      <span className="px-2 py-0.5 rounded-full bg-primary-tint text-primary font-caption text-[11px] font-bold">
                        {t('customer.aiBadge')}
                      </span>
                    </div>
                    <p className="font-body text-label text-secondary mt-1">
                      {t('ownerMenu.importSubtitle')}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={scanningBoard || publishingBulk}
                    onClick={() => menuBoardInputRef.current?.click()}
                    className="min-h-[48px] px-4 py-2 rounded-[12px] bg-primary hover:bg-primary-pressed text-white font-label-lg text-label flex items-center gap-2 disabled:opacity-60 transition shrink-0"
                  >
                    <Icon name="document_scanner" className="text-[19px]" />
                    <span>
                      {scanningBoard
                        ? t('ownerMenu.scanningMenu')
                        : t('ownerMenu.uploadMenuPhoto')}
                    </span>
                  </button>

                  <input
                    ref={menuBoardInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleMenuBoardUpload}
                    className="hidden"
                  />
                </div>

                <div className="space-y-2">
                  <label
                    htmlFor="manual-menu-lines"
                    className="block font-caption text-caption font-semibold text-secondary"
                  >
                    {t('ownerMenu.orPasteMenu')}
                  </label>
                  <textarea
                    id="manual-menu-lines"
                    rows={3}
                    value={manualText}
                    onChange={(e) => setManualText(e.target.value)}
                    placeholder={
                      'Masala Dosa - 70\nPav Bhaji - 90\nChicken Kathi Roll - 120'
                    }
                    className="w-full p-3 rounded-[12px] bg-surface-container-low border border-outline-variant font-body text-label text-on-surface placeholder:text-placeholder focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                  <button
                    type="button"
                    disabled={!manualText.trim() || publishingBulk}
                    onClick={handleParseManualLines}
                    className="min-h-[44px] px-4 rounded-[12px] bg-warm-hero border border-outline-variant hover:border-primary text-on-surface font-label text-label font-semibold disabled:opacity-50 transition"
                  >
                    {t('ownerMenu.parseMenuLines')}
                  </button>
                </div>

                {importError && (
                  <div className="rounded-[12px] bg-error-tint border border-error/20 px-3.5 py-2.5 font-caption text-caption text-error">
                    {importError}
                  </div>
                )}
                {importSuccess && (
                  <div className="rounded-[12px] bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 font-caption text-caption text-emerald-800">
                    {importSuccess}
                  </div>
                )}

                {importedDrafts.length > 0 && (
                  <div className="rounded-[14px] bg-warm-hero border border-primary/25 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-label-lg text-label text-on-surface">
                        {t('ownerMenu.reviewImported', {
                          count: importedDrafts.length,
                        })}
                      </span>
                      <button
                        type="button"
                        onClick={() => setImportedDrafts([])}
                        className="font-caption text-caption text-secondary hover:text-error underline"
                      >
                        {t('common.cancel')}
                      </button>
                    </div>

                    <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                      {importedDrafts.map((draft, idx) => (
                        <div
                          key={idx}
                          className="rounded-[12px] bg-white border border-outline-variant p-3 flex flex-col sm:flex-row sm:items-center gap-2"
                        >
                          <input
                            type="text"
                            value={draft.name}
                            onChange={(e) => {
                              const val = e.target.value;
                              setImportedDrafts((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, name: val } : row
                                )
                              );
                            }}
                            className="flex-1 min-w-0 h-10 px-2.5 rounded-[8px] border border-outline-variant font-label text-label text-on-surface"
                          />
                          <div className="flex items-center gap-2 shrink-0">
                            <input
                              type="number"
                              min={1}
                              max={50000}
                              value={draft.price}
                              onChange={(e) => {
                                const val = Math.max(1, Number(e.target.value) || 1);
                                setImportedDrafts((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, price: val } : row
                                  )
                                );
                              }}
                              className="w-20 h-10 px-2 rounded-[8px] border border-outline-variant font-label text-label tabular-nums text-on-surface"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setImportedDrafts((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, isVeg: !row.isVeg } : row
                                  )
                                )
                              }
                              className={`h-10 px-2.5 rounded-[8px] font-caption text-caption font-semibold border ${
                                draft.isVeg
                                  ? 'bg-emerald-50 border-emerald-500 text-emerald-700'
                                  : 'bg-primary-tint border-primary text-primary'
                              }`}
                            >
                              {draft.isVeg ? t('customer.veg') : t('customer.nonVeg')}
                            </button>
                            <button
                              type="button"
                              aria-label={t('ownerMenu.deleteDish')}
                              onClick={() =>
                                setImportedDrafts((prev) =>
                                  prev.filter((_, i) => i !== idx)
                                )
                              }
                              className="h-10 w-10 rounded-[8px] border border-outline-variant text-secondary hover:text-error flex items-center justify-center"
                            >
                              <Icon name="close" className="text-[18px]" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    <button
                      type="button"
                      disabled={publishingBulk}
                      onClick={() => void handlePublishImportedBulk()}
                      className="w-full min-h-[48px] py-2 px-4 rounded-[12px] bg-primary hover:bg-primary-pressed text-white font-label-lg text-label disabled:opacity-60 transition"
                    >
                      {publishingBulk
                        ? t('ownerMenu.publishingAll')
                        : t('ownerMenu.publishAllImported')}
                    </button>
                  </div>
                )}
              </section>
            )}

            {/* Owner / All-in-One ONLY: Single Dish Form */}
            {canAdd && (
              <section className="bg-white rounded-[16px] shadow-ambient border border-outline-variant p-6 space-y-5">
                <h2 className="font-heading text-heading text-on-surface">
                  {t('ownerMenu.addDishTitle')}
                </h2>

                <form onSubmit={handlePublishDish} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label
                        htmlFor="dish-name"
                        className="block font-label text-label font-semibold text-on-surface mb-1.5"
                      >
                        {t('ownerMenu.dishNameLabel')}
                      </label>
                      <input
                        id="dish-name"
                        type="text"
                        maxLength={80}
                        value={dishName}
                        onChange={(e) => setDishName(e.target.value)}
                        placeholder={t('ownerMenu.dishNamePlaceholder')}
                        className="w-full h-14 px-3.5 rounded-[12px] bg-surface-container-low border border-outline-variant font-body text-body text-on-surface placeholder:text-placeholder focus:outline-none focus:ring-2 focus:ring-primary"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="dish-price"
                        className="block font-label text-label font-semibold text-on-surface mb-1.5"
                      >
                        {t('ownerMenu.priceLabel')}
                      </label>
                      <input
                        id="dish-price"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={50000}
                        value={price}
                        onChange={(e) => setPrice(e.target.value)}
                        placeholder="90"
                        className="w-full h-14 px-3.5 rounded-[12px] bg-surface-container-low border border-outline-variant font-body text-body text-on-surface tabular-nums placeholder:text-placeholder focus:outline-none focus:ring-2 focus:ring-primary"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <button
                      type="button"
                      disabled={dishName.trim().length < 2 || writingAi}
                      onClick={() => void handleWriteWithAi()}
                      className="min-h-[48px] px-4 py-2 rounded-[12px] bg-warm-hero border border-primary/30 text-primary font-label-lg text-label flex items-center gap-2 hover:bg-primary-tint disabled:opacity-50 transition"
                    >
                      <Icon name="auto_awesome" className="text-[18px]" />
                      <span>
                        {writingAi
                          ? t('ownerMenu.writingWithAi')
                          : t('ownerMenu.writeWithAi')}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-primary-tint text-primary font-caption text-[11px] font-bold">
                        {t('customer.aiBadge')}
                      </span>
                    </button>

                    <div className="flex items-center gap-2">
                      <span className="font-caption text-caption text-secondary">
                        {t('ownerMenu.vegLabel')}:
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsVeg(true)}
                        className={`min-h-[40px] px-3 rounded-full font-caption text-caption font-semibold border transition ${
                          isVeg
                            ? 'bg-emerald-50 border-emerald-500 text-emerald-700'
                            : 'bg-white border-outline-variant text-secondary'
                        }`}
                      >
                        {t('customer.veg')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsVeg(false)}
                        className={`min-h-[40px] px-3 rounded-full font-caption text-caption font-semibold border transition ${
                          !isVeg
                            ? 'bg-primary-tint border-primary text-primary'
                            : 'bg-white border-outline-variant text-secondary'
                        }`}
                      >
                        {t('customer.nonVeg')}
                      </button>
                    </div>
                  </div>

                  {aiTextError && (
                    <div className="rounded-[12px] bg-error-tint border border-error/20 px-3.5 py-2.5 font-caption text-caption text-error">
                      {aiTextError}
                    </div>
                  )}

                  {aiDraft && (
                    <div className="rounded-[14px] bg-warm-hero border border-primary/25 p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-caption text-caption font-bold text-primary">
                          <Icon name="auto_awesome" className="text-[16px]" />
                          <span>{t('customer.aiBadge')}</span>
                        </span>
                        <span className="font-caption text-caption text-secondary">
                          {aiDraft.isVeg ? t('customer.veg') : t('customer.nonVeg')}
                        </span>
                      </div>
                      <p className="font-body text-label text-on-surface">
                        {aiDraft.description}
                      </p>
                      {aiDraft.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {aiDraft.tags.map((tag) => (
                            <span
                              key={tag}
                              className="px-2 py-0.5 rounded-full bg-white border border-outline-variant font-caption text-[11px] text-secondary"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="flex items-center gap-2 flex-wrap pt-1">
                        <button
                          type="button"
                          onClick={handleAcceptAiDraft}
                          className="min-h-[44px] px-4 rounded-[12px] bg-primary hover:bg-primary-pressed text-white font-label text-label font-semibold transition"
                        >
                          {t('ownerMenu.acceptAi')}
                        </button>
                        <button
                          type="button"
                          disabled={writingAi}
                          onClick={() => void handleWriteWithAi()}
                          className="min-h-[44px] px-4 rounded-[12px] bg-white border border-outline-variant hover:bg-surface-container-low text-on-surface font-label text-label font-semibold transition"
                        >
                          {t('ownerMenu.regenerateAi')}
                        </button>
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="dish-description"
                        className="font-label text-label font-semibold text-on-surface"
                      >
                        {t('ownerMenu.descriptionLabel')}
                      </label>
                      {aiDescriptionUsed && (
                        <span className="px-2 py-0.5 rounded-full bg-primary-tint text-primary font-caption text-[11px] font-bold">
                          {t('customer.aiBadge')}
                        </span>
                      )}
                    </div>
                    <textarea
                      id="dish-description"
                      rows={3}
                      maxLength={300}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Crisp spiced puffed rice bowl with tamarind chutney and roasted peanuts."
                      className="w-full p-3.5 rounded-[12px] bg-surface-container-low border border-outline-variant font-body text-body text-on-surface placeholder:text-placeholder focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="dish-tags"
                      className="block font-label text-label font-semibold text-on-surface mb-1.5"
                    >
                      {t('ownerMenu.tagsLabel')}
                    </label>
                    <input
                      id="dish-tags"
                      type="text"
                      value={tagsText}
                      onChange={(e) => setTagsText(e.target.value)}
                      placeholder="Spicy, Crispy, Street Style"
                      className="w-full h-14 px-3.5 rounded-[12px] bg-surface-container-low border border-outline-variant font-body text-body text-on-surface placeholder:text-placeholder focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>

                  <div className="rounded-[14px] border border-outline-variant bg-surface-container-low p-4 space-y-3">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        disabled={
                          dishName.trim().length < 2 || generatingPhoto || uploadingPhoto
                        }
                        onClick={() => void handleGeneratePhoto()}
                        className="min-h-[48px] px-4 py-2 rounded-[12px] bg-white border border-outline-variant hover:bg-warm-hero text-on-surface font-label text-label font-semibold flex items-center gap-2 disabled:opacity-50 transition"
                      >
                        <Icon name="image" className="text-[18px] text-primary" />
                        <span>
                          {generatingPhoto
                            ? t('ownerMenu.generatingPhoto')
                            : t('ownerMenu.generatePhoto')}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={uploadingPhoto || generatingPhoto}
                        onClick={() => fileInputRef.current?.click()}
                        className="min-h-[48px] px-4 py-2 rounded-[12px] bg-white border border-outline-variant hover:bg-warm-hero text-on-surface font-label text-label font-semibold flex items-center gap-2 disabled:opacity-50 transition"
                      >
                        <Icon name="upload" className="text-[18px] text-primary" />
                        <span>{t('ownerMenu.uploadPhoto')}</span>
                      </button>

                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleFileChange}
                        className="hidden"
                      />
                    </div>

                    {photoError && (
                      <div className="rounded-[12px] bg-error-tint border border-error/20 px-3.5 py-2.5 font-caption text-caption text-error">
                        {photoError}
                      </div>
                    )}

                    {imageUrl && (
                      <div className="flex items-center gap-3 pt-1">
                        <img
                          src={imageUrl}
                          alt={dishName || 'Dish preview'}
                          className="w-24 h-20 rounded-[12px] object-cover border border-outline-variant"
                        />
                        <div className="space-y-1">
                          {imageAiGenerated && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-primary-tint text-primary font-caption text-caption font-semibold">
                              <Icon name="auto_awesome" className="text-[13px]" />
                              {t('ownerMenu.aiGeneratedLabel')}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setImageId(null);
                              setImageUrl(null);
                              setImageAiGenerated(false);
                            }}
                            className="block font-caption text-caption text-secondary hover:text-error underline"
                          >
                            {t('ownerMenu.deleteDish')}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {saveError && (
                    <div className="rounded-[12px] bg-error-tint border border-error/20 px-3.5 py-2.5 font-caption text-caption text-error">
                      {saveError}
                    </div>
                  )}
                  {saveMessage && (
                    <div className="rounded-[12px] bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 font-caption text-caption text-emerald-800">
                      {saveMessage}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={savingDish}
                    className="w-full min-h-[56px] py-2.5 px-4 rounded-[16px] bg-primary hover:bg-primary-pressed text-white font-label-lg text-body-lg transition disabled:opacity-60"
                  >
                    {savingDish ? t('ownerMenu.publishing') : t('ownerMenu.publishDish')}
                  </button>
                </form>
              </section>
            )}

            {/* Published Menu List (Visible to Owner, Cashier, Cook, All-in-One) */}
            <section className="bg-white rounded-[16px] shadow-ambient border border-outline-variant p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-heading text-heading text-on-surface">
                  {t('ownerMenu.publishedList')}
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-surface-container-low text-secondary font-caption text-caption font-semibold tabular-nums">
                  {items.length}
                </span>
              </div>

              {loadingList ? (
                <p className="font-body text-label text-secondary">
                  {t('common.loading')}
                </p>
              ) : items.length === 0 ? (
                <p className="font-body text-label text-secondary">
                  {t('ownerMenu.emptyMenu')}
                </p>
              ) : (
                <div className="space-y-3">
                  {items.map((item) => {
                    const isAvailable = item.isAvailable !== false;
                    const qty = cart[item.id] || 0;

                    return (
                      <div
                        key={item.id}
                        className={`rounded-[14px] border p-4 space-y-3 transition ${
                          isAvailable
                            ? 'border-outline-variant bg-white'
                            : 'border-outline-variant bg-surface-container-low/70'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          {item.imageId && (
                            <div className="shrink-0 space-y-1">
                              <img
                                src={`/api/menu-images/${item.imageId}`}
                                alt={item.name}
                                className={`w-20 h-20 rounded-[12px] object-cover border border-outline-variant ${
                                  !isAvailable ? 'grayscale opacity-60' : ''
                                }`}
                              />
                              {item.imageAiGenerated && (
                                <span className="block text-center px-1.5 py-0.5 rounded bg-primary-tint text-primary font-caption text-[10px] font-semibold">
                                  {t('ownerMenu.aiGeneratedLabel')}
                                </span>
                              )}
                            </div>
                          )}

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-full font-caption text-[11px] font-semibold ${
                                  item.isVeg
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-primary-tint text-primary'
                                }`}
                              >
                                {item.isVeg ? t('customer.veg') : t('customer.nonVeg')}
                              </span>

                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-caption text-[11px] font-semibold ${
                                  isAvailable
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-red-100 text-red-800'
                                }`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${
                                    isAvailable ? 'bg-emerald-600' : 'bg-red-600'
                                  }`}
                                />
                                {isAvailable
                                  ? t('ownerMenu.available')
                                  : t('ownerMenu.unavailable')}
                              </span>

                              <span className="font-heading text-body-lg font-bold text-on-surface tabular-nums">
                                ₹{item.price}
                              </span>

                              {item.aiDescription && (
                                <span className="px-2 py-0.5 rounded-full bg-surface-container-low border border-outline-variant font-caption text-[11px] font-semibold text-secondary">
                                  {t('customer.aiBadge')}
                                </span>
                              )}
                            </div>

                            <h3
                              className={`font-heading text-body-lg font-bold break-words ${
                                isAvailable
                                  ? 'text-on-surface'
                                  : 'text-secondary line-through'
                              }`}
                            >
                              {item.name}
                            </h3>

                            {item.description && (
                              <p className="font-body text-label text-secondary break-words">
                                {item.description}
                              </p>
                            )}

                            {item.tags.length > 0 && (
                              <div className="flex flex-wrap gap-1.5 pt-0.5">
                                {item.tags.map((tag) => (
                                  <span
                                    key={tag}
                                    className="px-2 py-0.5 rounded-full bg-surface-container-low font-caption text-[11px] text-secondary"
                                  >
                                    {tag}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Item Actions Row — strictly role-based */}
                        <div className="flex items-center justify-between gap-2 flex-wrap pt-2 border-t border-outline-variant/60">
                          <div className="flex items-center gap-2 flex-wrap">
                            {/* Availability toggle (Owner, Cashier, Cook, All-in-One) */}
                            <button
                              type="button"
                              disabled={togglingId === item.id}
                              onClick={() =>
                                guardAction(() => handleToggleAvailability(item))
                              }
                              className={`min-h-[40px] px-3.5 rounded-[10px] font-caption text-caption font-semibold border transition disabled:opacity-50 ${
                                isAvailable
                                  ? 'bg-red-50 border-red-200 text-red-700 hover:bg-red-100'
                                  : 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                              }`}
                            >
                              {togglingId === item.id
                                ? t('common.saving')
                                : isAvailable
                                ? t('ownerMenu.markUnavailable')
                                : t('ownerMenu.markAvailable')}
                            </button>

                            {/* Edit button (Owner, Cashier, All-in-One — HIDDEN for Cook) */}
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => guardAction(() => openEditModal(item))}
                                className="min-h-[40px] px-3.5 rounded-[10px] border border-outline-variant bg-white hover:bg-surface-container-low text-on-surface font-caption text-caption font-semibold flex items-center gap-1 transition"
                              >
                                <Icon name="edit" className="text-[16px]" />
                                <span>{t('ownerMenu.editDish')}</span>
                              </button>
                            )}

                            {/* Remove button (Owner, All-in-One ONLY — HIDDEN for Cashier & Cook) */}
                            {canRemove && (
                              <button
                                type="button"
                                disabled={deletingId === item.id}
                                onClick={() =>
                                  guardAction(() => handleDeleteDish(item.id))
                                }
                                className="min-h-[40px] px-3 rounded-[10px] border border-outline-variant text-secondary hover:text-error hover:border-error/40 font-caption text-caption font-semibold transition disabled:opacity-50"
                              >
                                {t('ownerMenu.deleteDish')}
                              </button>
                            )}
                          </div>

                          {/* Counter order Add / Quantity controls (Cashier, Owner, All-in-One) */}
                          {canOrder && (
                            <div className="shrink-0">
                              {!truckIsOnline ? (
                                <span className="inline-flex items-center px-3 min-h-[40px] rounded-[10px] bg-surface-container-highest text-secondary font-caption text-caption font-semibold">
                                  Truck is closed
                                </span>
                              ) : !isAvailable ? (
                                <span className="inline-flex items-center px-3 min-h-[40px] rounded-[10px] bg-surface-container-highest text-secondary font-caption text-caption font-semibold">
                                  {t('ownerMenu.unavailable')}
                                </span>
                              ) : qty === 0 ? (
                                <button
                                  type="button"
                                  onClick={() => adjustCart(item, 1)}
                                  className="min-h-[40px] px-4 rounded-[10px] border border-primary text-primary hover:bg-primary-tint font-label text-caption font-semibold transition"
                                >
                                  + {t('customer.addItem')}
                                </button>
                              ) : (
                                <div className="inline-flex items-center rounded-[10px] border border-primary bg-primary-tint/50 overflow-hidden">
                                  <button
                                    type="button"
                                    aria-label={`Remove one ${item.name}`}
                                    onClick={() => adjustCart(item, -1)}
                                    className="w-10 h-10 flex items-center justify-center text-primary font-bold"
                                  >
                                    −
                                  </button>
                                  <span className="px-2.5 font-label-lg text-label tabular-nums text-on-surface">
                                    {qty}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label={`Add one ${item.name}`}
                                    onClick={() => adjustCart(item, 1)}
                                    className="w-10 h-10 flex items-center justify-center text-primary font-bold"
                                  >
                                    +
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Sticky Counter Cart Bar */}
          {canOrder && totalQty > 0 && (
            <div className="fixed bottom-4 left-0 right-0 z-30 px-5 flex justify-center">
              <div className="w-full max-w-[540px] rounded-[16px] bg-[#1C1C1C] text-white shadow-ambient px-4 py-3 flex items-center justify-between gap-3">
                <div>
                  <p className="font-caption text-caption text-white/75 tabular-nums">
                    {totalQty} {totalQty === 1 ? 'item' : 'items'}
                  </p>
                  <p className="font-heading text-heading font-bold tabular-nums">
                    ₹{totalPrice}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCart({})}
                    className="min-h-[44px] px-3 rounded-[10px] text-white/80 hover:text-white font-label text-caption font-semibold"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCheckoutError(null);
                      setCheckoutOpen(true);
                    }}
                    className="min-h-[46px] px-5 rounded-[12px] bg-primary hover:bg-primary-pressed text-white font-label-lg text-label transition"
                  >
                    {t('ownerMenu.reviewOrder')}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Edit Dish Modal */}
          {editingItem && canEdit && (
            <div
              role="dialog"
              aria-modal="true"
              className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-5"
              onClick={() => !savingEdit && setEditingItem(null)}
            >
              <form
                onSubmit={handleSaveEdit}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-[460px] bg-white rounded-[16px] shadow-ambient border border-outline-variant p-6 space-y-4 max-h-[90dvh] overflow-y-auto"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-heading text-heading text-on-surface">
                    {t('ownerMenu.editDishTitle')}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setEditingItem(null)}
                    aria-label={t('common.cancel')}
                    className="text-secondary hover:text-on-surface"
                  >
                    <Icon name="close" />
                  </button>
                </div>

                <div>
                  <label
                    htmlFor="edit-dish-name"
                    className="block font-label text-label font-semibold text-on-surface mb-1"
                  >
                    {t('ownerMenu.dishNameLabel')}
                  </label>
                  <input
                    id="edit-dish-name"
                    type="text"
                    maxLength={80}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full h-12 px-3 rounded-[10px] bg-surface-container-low border border-outline-variant font-body text-body focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="edit-dish-price"
                      className="block font-label text-label font-semibold text-on-surface mb-1"
                    >
                      {t('ownerMenu.priceLabel')}
                    </label>
                    <input
                      id="edit-dish-price"
                      type="number"
                      min={1}
                      max={50000}
                      value={editPrice}
                      onChange={(e) => setEditPrice(e.target.value)}
                      className="w-full h-12 px-3 rounded-[10px] bg-surface-container-low border border-outline-variant font-body text-body tabular-nums focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>

                  <div>
                    <span className="block font-label text-label font-semibold text-on-surface mb-1">
                      {t('ownerMenu.vegLabel')}
                    </span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditIsVeg(true)}
                        className={`flex-1 h-12 rounded-[10px] font-caption text-caption font-semibold border ${
                          editIsVeg
                            ? 'bg-emerald-50 border-emerald-500 text-emerald-700'
                            : 'bg-white border-outline-variant text-secondary'
                        }`}
                      >
                        {t('customer.veg')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditIsVeg(false)}
                        className={`flex-1 h-12 rounded-[10px] font-caption text-caption font-semibold border ${
                          !editIsVeg
                            ? 'bg-primary-tint border-primary text-primary'
                            : 'bg-white border-outline-variant text-secondary'
                        }`}
                      >
                        {t('customer.nonVeg')}
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="edit-dish-desc"
                    className="block font-label text-label font-semibold text-on-surface mb-1"
                  >
                    {t('ownerMenu.descriptionLabel')}
                  </label>
                  <textarea
                    id="edit-dish-desc"
                    rows={3}
                    maxLength={300}
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    className="w-full p-3 rounded-[10px] bg-surface-container-low border border-outline-variant font-body text-label focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>

                <div>
                  <label
                    htmlFor="edit-dish-tags"
                    className="block font-label text-label font-semibold text-on-surface mb-1"
                  >
                    {t('ownerMenu.tagsLabel')}
                  </label>
                  <input
                    id="edit-dish-tags"
                    type="text"
                    value={editTagsText}
                    onChange={(e) => setEditTagsText(e.target.value)}
                    className="w-full h-12 px-3 rounded-[10px] bg-surface-container-low border border-outline-variant font-body text-label focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>

                {editError && (
                  <p role="alert" className="font-caption text-caption text-error">
                    {editError}
                  </p>
                )}

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    disabled={savingEdit}
                    onClick={() => setEditingItem(null)}
                    className="min-h-[44px] px-4 rounded-[10px] border border-outline-variant font-label text-label font-semibold"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="min-h-[44px] px-5 rounded-[10px] bg-primary hover:bg-primary-pressed text-white font-label text-label font-semibold disabled:opacity-60"
                  >
                    {savingEdit ? t('common.saving') : t('ownerMenu.saveChanges')}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Counter Order Checkout Modal (Pauses 180s auto-return!) */}
          {checkoutOpen && canOrder && (
            <div
              role="dialog"
              aria-modal="true"
              className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-5"
              onClick={() => !placingOrder && setCheckoutOpen(false)}
            >
              <form
                onSubmit={handlePlaceCounterOrder}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-[440px] bg-white rounded-[16px] shadow-ambient border border-outline-variant p-6 space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-heading text-heading text-on-surface">
                    {t('ownerMenu.reviewOrder')}
                  </h2>
                  <button
                    type="button"
                    disabled={placingOrder}
                    onClick={() => setCheckoutOpen(false)}
                    aria-label={t('common.cancel')}
                    className="text-secondary hover:text-on-surface"
                  >
                    <Icon name="close" />
                  </button>
                </div>

                <ul className="divide-y divide-outline-variant max-h-60 overflow-y-auto">
                  {cartEntries.map(({ item, qty }) => (
                    <li
                      key={item.id}
                      className="py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="font-label-lg text-label text-on-surface truncate">
                          {qty}× {item.name}
                        </p>
                        <p className="font-caption text-caption text-secondary tabular-nums">
                          ₹{item.price} each
                        </p>
                      </div>
                      <span className="font-heading text-label-lg font-bold tabular-nums shrink-0">
                        ₹{item.price * qty}
                      </span>
                    </li>
                  ))}
                </ul>

                <div>
                  <span className="block font-label text-label font-semibold text-on-surface mb-1.5">
                    Payment method
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {(['cash', 'upi'] as const).map((pm) => (
                      <button
                        key={pm}
                        type="button"
                        onClick={() => setPaymentMethod(pm)}
                        className={`min-h-[42px] rounded-[10px] font-label text-label font-semibold border uppercase transition ${
                          paymentMethod === pm
                            ? 'bg-primary-tint border-primary text-primary'
                            : 'bg-surface-container-low border-outline-variant text-secondary hover:text-on-surface'
                        }`}
                      >
                        {pm === 'cash' ? 'Cash (Walk-up)' : 'UPI'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="counter-customer-name"
                      className="block font-caption text-caption font-semibold text-secondary mb-1"
                    >
                      Customer Name (optional)
                    </label>
                    <input
                      id="counter-customer-name"
                      type="text"
                      maxLength={60}
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Walk-in"
                      className="w-full h-11 px-3 rounded-[10px] bg-surface-container-low border border-outline-variant font-body text-label focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="counter-customer-phone"
                      className="block font-caption text-caption font-semibold text-secondary mb-1"
                    >
                      Mobile Number (optional)
                    </label>
                    <input
                      id="counter-customer-phone"
                      type="tel"
                      maxLength={16}
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="9876543210"
                      className="w-full h-11 px-3 rounded-[10px] bg-surface-container-low border border-outline-variant font-body text-label focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="counter-order-note"
                    className="block font-label text-label font-semibold text-on-surface mb-1"
                  >
                    Kitchen Note (optional)
                  </label>
                  <input
                    id="counter-order-note"
                    type="text"
                    maxLength={160}
                    value={orderNote}
                    onChange={(e) => setOrderNote(e.target.value)}
                    placeholder="e.g. Less spicy"
                    className="w-full h-12 px-3 rounded-[10px] bg-surface-container-low border border-outline-variant font-body text-label focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-outline-variant">
                  <span className="font-heading text-body-lg font-bold text-on-surface">
                    Total
                  </span>
                  <span className="font-heading text-heading font-bold text-primary tabular-nums">
                    ₹{totalPrice}
                  </span>
                </div>

                {checkoutError && (
                  <p role="alert" className="font-caption text-caption text-error">
                    {checkoutError}
                  </p>
                )}

                <div className="space-y-2 pt-1">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={placingOrder}
                      onClick={() => setCheckoutOpen(false)}
                      className="flex-1 min-h-[48px] rounded-[12px] border border-outline-variant font-label text-label font-semibold"
                    >
                      {t('common.cancel')}
                    </button>
                    <button
                      type="submit"
                      disabled={placingOrder || !truckIsOnline || cartEntries.length === 0}
                      className="flex-1 min-h-[48px] rounded-[12px] bg-primary hover:bg-primary-pressed text-white font-label-lg text-label disabled:opacity-60"
                    >
                      {!truckIsOnline
                        ? 'Truck is closed'
                        : placingOrder
                        ? t('ownerMenu.placingOrder')
                        : paymentMethod === 'cash'
                        ? 'Place Cash Order'
                        : 'Initiate UPI Payment'}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          )}
        </div>
      )}
    </StaffIdleGuard>
  );
}
