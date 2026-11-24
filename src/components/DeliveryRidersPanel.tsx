import { FormEvent, useState } from 'react';
import { Bike, Check, LocateFixed, MapPin, Plus, Trash2, Truck } from 'lucide-react';
import { PosOrder, RiderLocationRecord, RiderRecord } from '../types/pos';
import { RiderLiveMap } from './RiderLiveMap';

interface DeliveryRidersPanelProps {
  orders: PosOrder[];
  riders: RiderRecord[];
  riderLocations: RiderLocationRecord[];
  onRefreshLocations: () => void;
  refreshingLocations: boolean;
  serverConnected: boolean;
  onAssignRider: (orderId: number, riderId: number) => void;
  onUpdateStatus: (orderId: number, status: PosOrder['status']) => void;
  onDeleteOrder?: (orderId: number) => Promise<{ ok: boolean; message: string } | void> | void;
  onAddRider: (name: string, phone: string) => void;
  onToggleRider: (riderId: number) => void;
}

export function DeliveryRidersPanel({
  orders,
  riders,
  riderLocations,
  onRefreshLocations,
  refreshingLocations,
  serverConnected,
  onAssignRider,
  onUpdateStatus,
  onDeleteOrder,
  onAddRider,
  onToggleRider,
}: DeliveryRidersPanelProps) {
  const [riderName, setRiderName] = useState('');
  const [riderPhone, setRiderPhone] = useState('');
  const [focusedRiderId, setFocusedRiderId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const deliveryOrders = orders.filter((o) => o.serviceType === 'DELIVERY');
  const unassignedCount = deliveryOrders.filter((o) => !o.riderId).length;
  const liveGpsRiderIds = new Set(riderLocations.map((l) => l.riderId));

  const handleAddRider = (e: FormEvent) => {
    e.preventDefault();
    if (!riderName.trim()) return;
    onAddRider(riderName.trim(), riderPhone.trim());
    setRiderName('');
    setRiderPhone('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-zinc-800 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 dark:text-zinc-50">
            Delivery Dispatch &amp; Riders
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">
            Track live rider GPS positions on the map, assign delivery orders, and manage shift availability.
          </p>
        </div>
        <div className="font-mono text-xs text-slate-600 dark:text-zinc-400 tabular-nums">
          {deliveryOrders.length} deliveries · {unassignedCount} unassigned · {liveGpsRiderIds.size} live GPS
        </div>
      </div>

      {/* Live Rider GPS Tracking Map */}
      <RiderLiveMap
        riders={riders}
        orders={orders}
        riderLocations={riderLocations}
        focusedRiderId={focusedRiderId}
        onFocusRider={setFocusedRiderId}
        onRefreshLocations={onRefreshLocations}
        refreshingLocations={refreshingLocations}
        serverConnected={serverConnected}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.25fr_1fr]">
        <section className="surface-card p-6 space-y-4">
          <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
            Active Delivery Orders
          </h2>

          {!deliveryOrders.length ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-zinc-400">
              No delivery orders in the active shift yet.
            </div>
          ) : (
            <div className="space-y-3">
              {deliveryOrders.map((order) => (
                <div
                  key={order.id}
                  className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-slate-900 dark:text-zinc-100">
                          {order.orderNumber}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-500 dark:text-zinc-400">
                          {order.source.replace('_', ' ')}
                        </span>
                      </div>
                      <div className="mt-0.5 font-display text-sm font-semibold text-slate-900 dark:text-zinc-100">
                        {order.customerName}
                        {order.customerPhone ? ` · ${order.customerPhone}` : ''}
                      </div>
                      <div className="mt-1 flex items-start gap-1.5 text-xs text-slate-600 dark:text-zinc-400">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                        <span>{order.deliveryAddress || 'Address not provided'}</span>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="font-mono text-sm font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
                        Rs. {order.grandTotal.toLocaleString()}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-zinc-400">
                        {order.status}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-slate-200/70 dark:border-zinc-800 pt-3">
                    <Truck className="h-4 w-4 text-slate-500 shrink-0" strokeWidth={1.75} />
                    <select
                      value={order.riderId || ''}
                      onChange={(e) => {
                        const rid = Number(e.target.value);
                        if (rid) onAssignRider(order.id, rid);
                      }}
                      aria-label={`Select rider for ${order.orderNumber}`}
                      className="input-clean flex-1 min-w-[180px] py-1.5 text-xs"
                    >
                      <option value="">Assign delivery rider...</option>
                      {riders
                        .filter((r) => r.active)
                        .map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name} ({r.phone})
                          </option>
                        ))}
                    </select>

                    {order.riderId && (
                      <button
                        type="button"
                        onClick={() => setFocusedRiderId(order.riderId || null)}
                        className="btn-secondary btn-sm"
                        title="Focus assigned rider on live map"
                      >
                        <LocateFixed className="h-3.5 w-3.5" strokeWidth={1.75} />
                        <span>Track</span>
                      </button>
                    )}

                    {order.riderId && order.status !== 'Out for Delivery' && order.status !== 'Delivered' && (
                      <button
                        type="button"
                        onClick={() => onUpdateStatus(order.id, 'Out for Delivery')}
                        className="btn-secondary btn-sm"
                      >
                        Dispatch Rider
                      </button>
                    )}

                    {order.status !== 'Delivered' && (
                      <button
                        type="button"
                        onClick={() => onUpdateStatus(order.id, 'Delivered')}
                        className="btn-success btn-sm"
                      >
                        <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                        <span>Delivered</span>
                      </button>
                    )}

                    {onDeleteOrder && (
                      confirmDeleteId === order.id ? (
                        <div className="inline-flex items-center gap-1 ml-auto">
                          <button
                            type="button"
                            disabled={deletingId === order.id}
                            onClick={async () => {
                              setDeletingId(order.id);
                              try {
                                await onDeleteOrder(order.id);
                                setConfirmDeleteId(null);
                              } finally {
                                setDeletingId(null);
                              }
                            }}
                            className="btn-primary btn-sm"
                          >
                            {deletingId === order.id ? '...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="btn-secondary btn-sm"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(order.id)}
                          className="btn-danger-outline btn-sm ml-auto"
                          title="Delete delivery order"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          <span>Delete</span>
                        </button>
                      )
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="surface-card p-6 space-y-5 h-fit">
          <div>
            <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
              Delivery Riders Roster
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
              Add riders, toggle shift availability, or locate them on the map.
            </p>
          </div>

          <form onSubmit={handleAddRider} className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <input
              type="text"
              value={riderName}
              onChange={(e) => setRiderName(e.target.value)}
              placeholder="Rider name"
              className="input-clean py-1.5 text-xs"
            />
            <input
              type="tel"
              value={riderPhone}
              onChange={(e) => setRiderPhone(e.target.value)}
              placeholder="03xx-xxxxxxx"
              className="input-clean py-1.5 font-mono text-xs"
            />
            <button type="submit" className="btn-dark btn-md sm:col-span-2">
              <Plus className="h-4 w-4" strokeWidth={1.75} />
              <span>Add Delivery Rider</span>
            </button>
          </form>

          <div className="space-y-2 border-t border-slate-100 dark:border-zinc-800 pt-4">
            {riders.map((rider) => {
              const hasLiveGps = liveGpsRiderIds.has(rider.id);
              return (
                <div
                  key={rider.id}
                  className={`flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 transition-colors ${
                    focusedRiderId === rider.id
                      ? 'border-slate-900 dark:border-zinc-200 bg-slate-100/90 dark:bg-zinc-900'
                      : 'border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Bike className="h-4 w-4 text-slate-500 dark:text-zinc-400 shrink-0" strokeWidth={1.75} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                        <span className="truncate">{rider.name}</span>
                        {hasLiveGps && (
                          <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" title="Live GPS active" />
                        )}
                      </div>
                      <div className="font-mono text-xs text-slate-500 dark:text-zinc-400">
                        {rider.phone || 'Active Rider'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {rider.active && (
                      <button
                        type="button"
                        onClick={() => setFocusedRiderId(rider.id)}
                        className="btn-secondary btn-sm px-2"
                        title={`Locate ${rider.name} on map`}
                        aria-label={`Locate ${rider.name} on map`}
                      >
                        <LocateFixed className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onToggleRider(rider.id)}
                      className={rider.active ? 'btn-success btn-sm' : 'btn-secondary btn-sm'}
                    >
                      {rider.active ? 'On Duty' : 'Off Duty'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
