export type UserRole = 'customer' | 'owner' | 'cashier' | 'cook' | 'all_in_one';
export type StaffRole = 'owner' | 'cashier' | 'cook' | 'all_in_one';
export type UserStatus = 'active' | 'pending' | 'disabled';
export type JoinRequestStatus = 'pending' | 'approved' | 'rejected';

export type LangCode = 'en' | 'te' | 'kn' | 'hi' | 'ta';

export const SUPPORTED_LANGUAGES: ReadonlyArray<{
  code: LangCode;
  nativeLabel: string;
  englishName: string;
}> = [
  { code: 'en', nativeLabel: 'English', englishName: 'English' },
  { code: 'te', nativeLabel: 'తెలుగు', englishName: 'Telugu' },
  { code: 'kn', nativeLabel: 'ಕನ್ನಡ', englishName: 'Kannada' },
  { code: 'hi', nativeLabel: 'हिन्दी', englishName: 'Hindi' },
  { code: 'ta', nativeLabel: 'தமிழ்', englishName: 'Tamil' },
] as const;

export const ROLE_DESTINATIONS: Record<UserRole, string> = {
  customer: '/customer',
  owner: '/owner',
  cashier: '/counter',
  cook: '/kitchen',
  all_in_one: '/owner',
};

export interface UserRecord {
  id: string;
  phone: string;
  name: string;
  role: UserRole;
  passwordHash: string | null;
  truckId: string | null;
  status: UserStatus;
  preferredLanguage: LangCode;
  createdAt: number;
  lastLoginAt: number | null;
  failedLoginAttempts: number;
  lockedUntil: number | null;
  invitedByOwner?: boolean;
}

export interface StaffListItem {
  id: string;
  name: string;
  initials: string;
  phone: string;
  role: StaffRole;
  truckId: string;
  status: UserStatus;
  hasPassword: boolean;
  isSelf: boolean;
}

export interface JoinRequestItem {
  id: string;
  userId: string;
  userName: string;
  userPhone: string;
  truckId: string;
  role: 'cashier' | 'cook' | 'all_in_one';
  status: JoinRequestStatus;
  createdAt: number;
}

export interface TruckRecord {
  id: string;
  name: string;
  truckCode: string;
  ownerId: string;
  isOnline: boolean;
  upiId?: string | null;
  upiPayeeName?: string | null;
  upiEnabled?: boolean;
  createdAt: number;
  updatedAt?: number;
  updatedBy?: string;
}

export interface SessionPayload {
  userId: string;
  role: UserRole;
  truckId: string | null;
  name: string;
  preferredLanguage: LangCode;
  rememberMe?: boolean;
}

export type TrustedDeviceKind = 'customer' | 'staff' | 'shared_tablet';

export interface DevicePayload {
  deviceId: string;
  kind: TrustedDeviceKind;
  userId: string;
  role: UserRole;
  name: string;
  truckId: string | null;
}

export interface SharedTabletTile {
  userId: string;
  name: string;
  initials: string;
  role: StaffRole;
  hasPin: boolean;
  lockedUntil: number | null;
  requiresPasswordAfterLock: boolean;
}

export interface TrustedDeviceListItem {
  id: string;
  kind: TrustedDeviceKind;
  userId: string;
  userName: string;
  role: UserRole;
  truckId: string | null;
  label: string;
  hasPin: boolean;
  revoked: boolean;
  isCurrentDevice: boolean;
  lastUsedAt: number;
  createdAt: number;
  expiresAt: number;
}

export interface ReverifyPayload {
  userId: string;
  method: 'password' | 'otp';
}

export interface OtpVerifiedPayload {
  phone: string;
  purpose: 'signup' | 'reset';
}

export type SupportedLocale = LangCode;

export interface MenuItemTranslation {
  name: string;
  description: string;
}

export interface MenuItemRecord {
  id: string;
  truckId: string;
  name: string;
  description: string;
  price: number;
  isVeg: boolean;
  isAvailable: boolean;
  tags: string[];
  imageId: string | null;
  imageAiGenerated: boolean;
  aiDescription: boolean;
  translations?: Partial<Record<LangCode, MenuItemTranslation>>;
  createdAt: number;
  updatedAt?: number;
}

export type OrderItemStatus = 'new' | 'preparing' | 'ready';
export type OrderStatus =
  | 'payment_pending'
  | 'placed'
  | 'new'
  | 'preparing'
  | 'partially_ready'
  | 'ready'
  | 'collected'
  | 'completed'
  | 'expired'
  | 'expired_refunded';

export type PaymentMethod = 'cash' | 'upi' | 'card' | 'online';
export type PaymentProviderKind = 'cashfree' | 'mock' | 'counter_cash';
export type PaymentStatus =
  | 'pending'
  | 'captured'
  | 'cash_collected'
  | 'failed'
  | 'refund_initiated'
  | 'refund_failed'
  | 'refunded';

export type RefundState = 'PENDING' | 'CONFIRMED' | 'COMPLETED' | 'FAILED';

export interface OrderPaymentInfo {
  method: 'upi' | 'cash';
  provider: PaymentProviderKind;
  status: PaymentStatus;
  merchantOrderId: string | null;
  gatewayOrderId?: string | null;
  gatewayPaymentId?: string | null;
  paymentSessionId?: string | null;
  gatewayTransactionId: string | null;
  utr?: string | null;
  amountPaise: number;
  ownerUpiSnapshot: string | null;
  collectedByStaffId: string | null;
  collectedByStaffName: string | null;
  paidAt: number | null;
  merchantRefundId?: string | null;
  refundId: string | null;
  refundState?: RefundState | null;
  refundedAt: number | null;
}

export interface OrderItemEntry {
  dishId: string;
  name: string;
  price: number;
  quantity: number;
  isVeg: boolean;
  status?: OrderItemStatus;
  startedAt?: number | null;
  readyAt?: number | null;
  updatedByName?: string;
  updatedByRole?: UserRole;
}

export interface OrderActionEntry {
  action: string;
  fromStatus: OrderStatus | OrderItemStatus | null;
  toStatus: OrderStatus | OrderItemStatus;
  itemIndex?: number;
  itemName?: string;
  performedByUserId: string;
  performedByName: string;
  performedByRole: UserRole;
  at: number;
}

export interface OrderRecord {
  id: string;
  orderNumber: string | null;
  truckId: string;
  truckCode: string;
  truckName: string;
  customerId: string | null;
  customerFirstName: string;
  customerPhone?: string | null;
  customerEmail?: string | null;
  placedByStaffId?: string | null;
  items: OrderItemEntry[];
  total: number;
  status: OrderStatus;
  note?: string;
  createdAt: number;
  updatedAt: number;
  expiresAt?: number | null;
  readyAt?: number | null;
  collectedAt?: number | null;
  customerNotifiedAt?: number | null;
  placedByName?: string;
  placedByRole?: UserRole;
  paymentMethod?: PaymentMethod;
  paymentStatus?: 'paid' | 'pending';
  payment?: OrderPaymentInfo;
  lastActionByName?: string;
  lastActionByRole?: UserRole;
  actionLog?: OrderActionEntry[];
}
