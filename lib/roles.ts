import type { StaffRole, UserRole } from './types';

export function isStaffRole(role: UserRole | null | undefined): role is StaffRole {
  return (
    role === 'owner' ||
    role === 'cashier' ||
    role === 'cook' ||
    role === 'all_in_one'
  );
}

export function isOwnerLike(role: UserRole | null | undefined): boolean {
  return role === 'owner' || role === 'all_in_one';
}

export function isAllInOne(role: UserRole | null | undefined): boolean {
  return role === 'all_in_one';
}

// Menu permissions
export function canViewMenu(role: UserRole | null | undefined): boolean {
  return isStaffRole(role);
}

export function canAddMenuItem(role: UserRole | null | undefined): boolean {
  return role === 'owner' || role === 'all_in_one';
}

export function canRemoveMenuItem(role: UserRole | null | undefined): boolean {
  return role === 'owner' || role === 'all_in_one';
}

export function canEditMenuItem(role: UserRole | null | undefined): boolean {
  return role === 'owner' || role === 'cashier' || role === 'all_in_one';
}

export function canToggleMenuAvailability(role: UserRole | null | undefined): boolean {
  return isStaffRole(role);
}

// Order permissions
export function canCreateStaffOrder(role: UserRole | null | undefined): boolean {
  return role === 'cashier' || role === 'owner' || role === 'all_in_one';
}

export function canCompleteOrder(role: UserRole | null | undefined): boolean {
  return role === 'cashier' || role === 'owner' || role === 'all_in_one';
}

export function canPrepOrderItems(role: UserRole | null | undefined): boolean {
  return isStaffRole(role);
}

export function getMenuRouteForRole(role: UserRole | null | undefined): string {
  if (role === 'cashier') return '/counter/menu';
  if (role === 'cook') return '/kitchen/menu';
  return '/owner/menu';
}
