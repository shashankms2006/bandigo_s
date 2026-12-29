'use client';

import React from 'react';
import { MenuManagementView } from '@/components/MenuManagementView';

export default function CounterMenuPage() {
  return <MenuManagementView station="counter" autoReturnToOrders />;
}
