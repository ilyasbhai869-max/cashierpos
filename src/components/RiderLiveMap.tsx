import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  APIProvider,
  APILoadingStatus,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  useAdvancedMarkerRef,
  useApiIsLoaded,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Bike,
  Crosshair,
  MapPin,
  Navigation,
  Play,
  Radio,
  RefreshCw,
  Square,
  Store,
} from 'lucide-react';
import { PosOrder, RiderLocationRecord, RiderRecord } from '../types/pos';
import { formatKarachiOrderTime } from '../utils/karachiTime';

// Default branch dispatch center (Main RCD Road, Hub Chowki)
const STORE_ORIGIN = {
  lat: 25.0219,
  lng: 66.8981,
};

// Local demo patrol loops radiating from the branch dispatch center
const DEMO_ROUTES: { lat: number; lng: number }[][] = [
  [
    { lat: 25.0219, lng: 66.8981 },
    { lat: 25.0242, lng: 66.8994 },
    { lat: 25.0271, lng: 66.9012 },
    { lat: 25.0294, lng: 66.9035 },
    { lat: 25.0265, lng: 66.9048 },
    { lat: 25.0235, lng: 66.9016 },
  ],
  [
    { lat: 25.0219, lng: 66.8981 },
    { lat: 25.0195, lng: 66.8962 },
    { lat: 25.0168, lng: 66.8938 },
    { lat: 25.0149, lng: 66.8969 },
    { lat: 25.0176, lng: 66.8995 },
    { lat: 25.0204, lng: 66.8991 },
  ],
  [
    { lat: 25.0219, lng: 66.8981 },
    { lat: 25.0228, lng: 66.8942 },
    { lat: 25.0256, lng: 66.8919 },
    { lat: 25.0282, lng: 66.8944 },
    { lat: 25.0261, lng: 66.8972 },
    { lat: 25.0236, lng: 66.8977 },
  ],
];

interface TrackedRiderPin {
  rider: RiderRecord;
  position: { lat: number; lng: number };
  activeOrder?: PosOrder;
  recordedAt: string;
  isSimulated: boolean;
  speedKmh?: number | null;
}

interface RiderLiveMapProps {
  riders: RiderRecord[];
  orders: PosOrder[];
  riderLocations: RiderLocationRecord[];
  focusedRiderId: number | null;
  onFocusRider: (riderId: number | null) => void;
  onRefreshLocations: () => void;
  refreshingLocations: boolean;
  serverConnected: boolean;
}

function interpolateRoute(
  route: { lat: number; lng: number }[],
  progress: number
): { lat: number; lng: number } {
  const n = route.length;
  const scaled = ((progress % 1) + 1) % 1 * n;
  const idx = Math.floor(scaled) % n;
  const nextIdx = (idx + 1) % n;
  const frac = scaled - Math.floor(scaled);
  const a = route[idx];
  const b = route[nextIdx];
  return {
    lat: a.lat + (b.lat - a.lat) * frac,
    lng: a.lng + (b.lng - a.lng) * frac,
  };
}

function MapCameraController({
  focusedPin,
  fitTrigger,
  trackedPins,
}: {
  focusedPin: TrackedRiderPin | null;
  fitTrigger: number;
  trackedPins: TrackedRiderPin[];
}) {
  const map = useMap();
  const coreLib = useMapsLibrary('core');

  useEffect(() => {
    if (!map || !focusedPin) return;
    map.panTo(focusedPin.position);
    const currentZoom = map.getZoom() ?? 14;
    if (currentZoom < 15) {
      map.setZoom(15);
    }
  }, [map, focusedPin?.rider.id]);

  useEffect(() => {
    if (!map || !coreLib || fitTrigger === 0) return;
    if (trackedPins.length === 0) {
      map.panTo(STORE_ORIGIN);
      map.setZoom(14);
      return;
    }
    const bounds = new coreLib.LatLngBounds();
    bounds.extend(STORE_ORIGIN);
    for (const pin of trackedPins) {
      bounds.extend(pin.position);
    }
    map.fitBounds(bounds, 56);
  }, [map, coreLib, fitTrigger, trackedPins]);

  return null;
}

function RiderAdvancedPin({
  pin,
  isSelected,
  onSelect,
  onClose,
}: {
  pin: TrackedRiderPin;
  isSelected: boolean;
  onSelect: () => void;
  onClose: () => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const isOut = pin.activeOrder?.status === 'Out for Delivery';

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={pin.position}
        onClick={onSelect}
        title={`${pin.rider.name}${pin.activeOrder ? ` · ${pin.activeOrder.orderNumber}` : ''}`}
      >
        <div
          className={`group relative flex items-center gap-1.5 rounded-full border-2 px-2.5 py-1 shadow-lg transition-transform cursor-pointer select-none ${
            isSelected
              ? 'scale-110 border-white bg-slate-950 text-white ring-2 ring-emerald-400'
              : isOut
              ? 'border-white bg-emerald-600 text-white hover:scale-105'
              : 'border-white bg-blue-600 text-white hover:scale-105'
          }`}
        >
          <span className="relative flex h-2 w-2 shrink-0">
            <span
              className={`absolute inline-flex h-full w-full rounded-full opacity-75 animate-ping ${
                pin.isSimulated ? 'bg-amber-300' : 'bg-emerald-300'
              }`}
            />
            <span
              className={`relative inline-flex h-2 w-2 rounded-full ${
                pin.isSimulated ? 'bg-amber-300' : 'bg-emerald-200'
              }`}
            />
          </span>
          <Bike className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
          <span className="text-[11px] font-bold tracking-tight whitespace-nowrap">
            {pin.rider.name}
          </span>
        </div>
      </AdvancedMarker>

      {isSelected && marker && (
        <InfoWindow anchor={marker} onCloseClick={onClose} maxWidth={260}>
          <div className="p-1 text-slate-900 space-y-1.5 min-w-[200px]">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-1.5">
              <div>
                <div className="text-sm font-bold text-slate-950">{pin.rider.name}</div>
                <div className="font-mono text-[11px] text-slate-600">
                  {pin.rider.phone || 'Active Rider'}
                </div>
              </div>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                  pin.isSimulated
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {pin.isSimulated ? 'Demo GPS' : 'Live GPS'}
              </span>
            </div>

            {pin.activeOrder ? (
              <div className="space-y-1 text-xs">
                <div className="flex items-center justify-between font-mono font-bold text-slate-900">
                  <span>{pin.activeOrder.orderNumber}</span>
                  <span>Rs. {pin.activeOrder.grandTotal.toLocaleString()}</span>
                </div>
                <div className="font-medium text-slate-800">
                  {pin.activeOrder.customerName}
                  {pin.activeOrder.customerPhone ? ` · ${pin.activeOrder.customerPhone}` : ''}
                </div>
                {pin.activeOrder.deliveryAddress && (
                  <div className="text-[11px] text-slate-600 leading-snug">
                    {pin.activeOrder.deliveryAddress}
                  </div>
                )}
                <div className="text-[11px] font-semibold text-emerald-700">
                  Status: {pin.activeOrder.status} ({pin.activeOrder.paymentStatus})
                </div>
              </div>
            ) : (
              <div className="text-xs text-slate-600">
                On duty · Waiting for next delivery dispatch.
              </div>
            )}

            <div className="flex items-center justify-between border-t border-slate-200 pt-1.5 font-mono text-[10px] text-slate-500">
              <span>
                {pin.position.lat.toFixed(5)}, {pin.position.lng.toFixed(5)}
              </span>
              <span>{formatKarachiOrderTime(pin.recordedAt)}</span>
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function StoreHqPin() {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [open, setOpen] = useState(false);

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={STORE_ORIGIN}
        onClick={() => setOpen((v) => !v)}
        title="Agha Pizza & Food Centre (Dispatch HQ)"
      >
        <div className="flex items-center gap-1.5 rounded-lg border-2 border-white bg-red-600 px-2.5 py-1 text-white shadow-lg cursor-pointer select-none">
          <Store className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
          <span className="text-[11px] font-bold tracking-tight whitespace-nowrap">
            Agha Pizza HQ
          </span>
        </div>
      </AdvancedMarker>

      {open && marker && (
        <InfoWindow anchor={marker} onCloseClick={() => setOpen(false)} maxWidth={220}>
          <div className="p-1 text-slate-900">
            <div className="text-xs font-bold">Agha Pizza &amp; Food Centre</div>
            <div className="mt-0.5 text-[11px] text-slate-600">
              Main RCD Road, Near Lucky Medical, Hub
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function MapStatusOverlay() {
  const isLoaded = useApiIsLoaded();
  const status = useApiLoadingStatus();

  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-100/95 dark:bg-zinc-900/95 p-6 text-center">
        <div className="max-w-sm space-y-2">
          <MapPin className="mx-auto h-6 w-6 text-amber-600" strokeWidth={1.75} />
          <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
            Unable to load Google Maps
          </div>
          <p className="text-xs text-slate-600 dark:text-zinc-400">
            Please check your internet connection or API key quota. Live rider coordinates will still update below.
          </p>
        </div>
      </div>
    );
  }

  if (!isLoaded) {
    return (
      <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-100/80 dark:bg-zinc-900/80">
        <div className="flex items-center gap-2 rounded-lg bg-white dark:bg-zinc-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-zinc-200 shadow-sm border border-slate-200 dark:border-zinc-800">
          <RefreshCw className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
          <span>Loading live rider map...</span>
        </div>
      </div>
    );
  }

  return null;
}

export function RiderLiveMap({
  riders,
  orders,
  riderLocations,
  focusedRiderId,
  onFocusRider,
  onRefreshLocations,
  refreshingLocations,
  serverConnected,
}: RiderLiveMapProps) {
  const mapsApiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  const [simulationOn, setSimulationOn] = useState(false);
  const [simTick, setSimTick] = useState(0);
  const [fitTrigger, setFitTrigger] = useState(0);

  // Smooth simulated rider movement when manager toggles Demo Movement Mode
  useEffect(() => {
    if (!simulationOn) return;
    const timer = window.setInterval(() => {
      setSimTick((t) => t + 1);
    }, 1200);
    return () => window.clearInterval(timer);
  }, [simulationOn]);

  // Index live GPS records by riderId using plain Record (avoid shadowing Map constructor)
  const liveByRider = useMemo(() => {
    const dict: Record<number, RiderLocationRecord> = {};
    for (const loc of riderLocations) {
      dict[loc.riderId] = loc;
    }
    return dict;
  }, [riderLocations]);

  // Map each rider to their newest active delivery order
  const activeOrderByRider = useMemo(() => {
    const dict: Record<number, PosOrder> = {};
    for (const ord of orders) {
      if (
        ord.serviceType === 'DELIVERY' &&
        ord.riderId &&
        ord.status !== 'Delivered' &&
        ord.status !== 'Cancelled'
      ) {
        if (!dict[ord.riderId]) {
          dict[ord.riderId] = ord;
        }
      }
    }
    return dict;
  }, [orders]);

  // Combine live GPS from agha.pizza with optional simulated movement
  const trackedPins = useMemo<TrackedRiderPin[]>(() => {
    const activeRiders = riders.filter((r) => r.active);
    const list: TrackedRiderPin[] = [];

    activeRiders.forEach((rider, idx) => {
      const live = liveByRider[rider.id];
      const activeOrder = activeOrderByRider[rider.id];

      if (live && !simulationOn) {
        list.push({
          rider,
          position: { lat: live.latitude, lng: live.longitude },
          activeOrder,
          recordedAt: live.recordedAt,
          isSimulated: false,
          speedKmh: live.speedKmh,
        });
      } else if (simulationOn) {
        const route = DEMO_ROUTES[idx % DEMO_ROUTES.length];
        const progress = (simTick * 0.035 + idx * 0.27) % 1;
        const pos = interpolateRoute(route, progress);
        list.push({
          rider,
          position: pos,
          activeOrder,
          recordedAt: new Date().toISOString(),
          isSimulated: true,
          speedKmh: 24 + (idx % 3) * 6,
        });
      }
    });

    return list;
  }, [riders, liveByRider, activeOrderByRider, simulationOn, simTick]);

  const focusedPin = useMemo(
    () => trackedPins.find((p) => p.rider.id === focusedRiderId) || null,
    [trackedPins, focusedRiderId]
  );

  const handleFitAll = useCallback(() => {
    onFocusRider(null);
    setFitTrigger((n) => n + 1);
  }, [onFocusRider]);

  return (
    <section className="surface-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-zinc-800 px-5 py-3.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200/70 dark:border-emerald-900/60 shrink-0">
            <Navigation className="h-4 w-4" strokeWidth={1.85} />
          </div>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100 leading-tight">
              Live Rider GPS Tracking Map
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 truncate">
              {simulationOn
                ? `Simulated live fleet movement active (${trackedPins.length} riders moving)`
                : trackedPins.length > 0
                ? `${trackedPins.length} rider${trackedPins.length === 1 ? '' : 's'} reporting live GPS from Rider App`
                : serverConnected
                ? 'Polling agha.pizza every 6s — waiting for Rider App GPS ping (or click Simulate Fleet to test)'
                : 'Connect to agha.pizza or click Simulate Fleet to preview live rider movement'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSimulationOn((v) => !v)}
            className={simulationOn ? 'btn-danger btn-sm' : 'btn-secondary btn-sm'}
          >
            {simulationOn ? (
              <>
                <Square className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Stop Simulation</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Simulate Fleet</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleFitAll}
            className="btn-secondary btn-sm"
            title="Fit all riders and store in view"
          >
            <Crosshair className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Recenter</span>
          </button>

          <button
            type="button"
            onClick={onRefreshLocations}
            disabled={refreshingLocations}
            className="btn-secondary btn-sm"
            title="Refresh live GPS coordinates from agha.pizza"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshingLocations ? 'animate-spin' : ''}`}
              strokeWidth={1.75}
            />
            <span>Refresh GPS</span>
          </button>
        </div>
      </div>

      {/* Explicit container height prevents CF2 0x0 collapse */}
      <div className="relative h-[420px] w-full bg-slate-100 dark:bg-zinc-900">
        {mapsApiKey ? (
          <APIProvider
            apiKey={mapsApiKey}
            libraries={['marker']}
            language="en"
            region="PK"
          >
            <MapStatusOverlay />
            <GoogleMap
              mapId="DEMO_MAP_ID"
              defaultCenter={STORE_ORIGIN}
              defaultZoom={14}
              gestureHandling="greedy"
              streetViewControl={false}
              mapTypeControl={true}
              fullscreenControl={true}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              style={{ width: '100%', height: '100%' }}
              onClick={() => onFocusRider(null)}
            >
              <MapCameraController
                focusedPin={focusedPin}
                fitTrigger={fitTrigger}
                trackedPins={trackedPins}
              />
              <StoreHqPin />
              {trackedPins.map((pin) => (
                <RiderAdvancedPin
                  key={pin.rider.id}
                  pin={pin}
                  isSelected={focusedRiderId === pin.rider.id}
                  onSelect={() => onFocusRider(pin.rider.id)}
                  onClose={() => onFocusRider(null)}
                />
              ))}
            </GoogleMap>
          </APIProvider>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center">
            <MapPin className="h-7 w-7 text-slate-400" strokeWidth={1.75} />
            <div className="mt-2 text-sm font-semibold text-slate-900 dark:text-zinc-100">
              Google Maps API key not configured
            </div>
            <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-zinc-400">
              Set <code className="font-mono">VITE_GOOGLE_MAPS_API_KEY</code> in your environment to display the live Google Map.
            </p>
          </div>
        )}
      </div>

      {/* Compact live rider telemetry strip */}
      <div className="border-t border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 px-5 py-3">
        <div className="flex flex-wrap items-center gap-2">
          {riders.filter((r) => r.active).length === 0 ? (
            <span className="text-xs text-slate-500 dark:text-zinc-400">
              No active riders on duty. Add or activate a rider below to begin tracking.
            </span>
          ) : (
            riders
              .filter((r) => r.active)
              .map((rider) => {
                const pin = trackedPins.find((p) => p.rider.id === rider.id);
                const activeOrd = activeOrderByRider[rider.id];
                const selected = focusedRiderId === rider.id;
                return (
                  <button
                    key={rider.id}
                    type="button"
                    onClick={() => {
                      if (!pin && !simulationOn) {
                        setSimulationOn(true);
                      }
                      onFocusRider(rider.id);
                    }}
                    className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                      selected
                        ? 'border-slate-900 dark:border-zinc-100 bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                        : 'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-800 dark:text-zinc-200 hover:border-slate-300 dark:hover:border-zinc-700'
                    }`}
                  >
                    <Radio
                      className={`h-3.5 w-3.5 shrink-0 ${
                        pin
                          ? pin.isSimulated
                            ? 'text-amber-500'
                            : 'text-emerald-500'
                          : 'text-slate-400'
                      }`}
                      strokeWidth={2}
                    />
                    <span className="font-semibold">{rider.name}</span>
                    {activeOrd && (
                      <span className="font-mono text-[11px] opacity-80">
                        · {activeOrd.orderNumber}
                      </span>
                    )}
                    <span className="font-mono text-[10.5px] opacity-70">
                      {pin
                        ? `${pin.position.lat.toFixed(4)}, ${pin.position.lng.toFixed(4)}`
                        : 'No GPS yet'}
                    </span>
                  </button>
                );
              })
          )}
        </div>
      </div>
    </section>
  );
}
