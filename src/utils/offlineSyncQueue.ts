import { CartItem, OrderServiceType, OrderStatus } from '../types/pos';

const OFFLINE_QUEUE_KEY = 'agha_pos_offline_queue_v1';

export interface OfflineCreateOrderPayload {
  serviceType: OrderServiceType;
  tableNumber?: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  riderId: number | null;
  cashierId?: number;
  cashierName?: string;
  collectedBy?: string;
  discount: number;
  deliveryCharge: number;
  notes: string;
  paidNow: boolean;
  autoPrint: boolean;
  items: CartItem[];
}

export type OfflineSyncItem =
  | {
      id: string;
      type: 'create_order';
      createdAt: string;
      localOrderId: number;
      payload: OfflineCreateOrderPayload;
    }
  | {
      id: string;
      type: 'assign_rider';
      createdAt: string;
      orderId: number;
      riderId: number;
    }
  | {
      id: string;
      type: 'take_payment';
      createdAt: string;
      orderId: number;
      collectedById?: number;
      collectedBy?: string;
    }
  | {
      id: string;
      type: 'update_status';
      createdAt: string;
      orderId: number;
      status: OrderStatus;
    }
  | {
      id: string;
      type: 'add_order_items';
      createdAt: string;
      orderId: number;
      items: CartItem[];
      notes?: string;
      paidNow?: boolean;
      autoPrint?: boolean;
    };

export function readOfflineSyncQueue(): OfflineSyncItem[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineSyncItem[]) : [];
  } catch {
    return [];
  }
}

export function writeOfflineSyncQueue(queue: OfflineSyncItem[]): void {
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
  } catch {
    // Ignore storage quota errors
  }
}
