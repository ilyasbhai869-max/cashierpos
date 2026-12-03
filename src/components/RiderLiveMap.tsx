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
  Battery,
  Bike,
  Clock,
  Compass,
  Crosshair,
  Gauge,
  MapPin,
  Navigation,
  Radio,
  RefreshCw,
  Store,
} from 'lucide-react';
import { PosOrder, RiderLocationRecord, RiderRecord } from '../types/pos';
import { formatKarachiOrderTime } from '../utils/karachiTime';

// Branch dispatch center (Main RCD Road, Hub Chowki)
const STORE_ORIGIN = {
  lat: 25.0219,
  lng: 66.8981,
};

interface TrackedRiderPin {
  rider: RiderRecord;
  position: { lat: number; lng: number };
  activeOrder?: PosOrder;
  recordedAt: string;
  speedKmh: number;
  heading: number | null;
  accuracyM: number | null;
  batteryPct: number | null;
  distanceFromStoreKm: number;
  ageSeconds: number;
  isStale: boolean;
  isMoving: boolean;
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

function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinDLng * sinDLng;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

function headingToCompass(deg: number | null): string {
  if (deg === null || !Number.isFinite(deg)) return '—';
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return `${dirs[idx]} (${Math.round(deg)}°)`;
}

function parseTimestampMs(raw: string): number {
  if (!raw) return 0;
  const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T');
  const withTz = /(Z|[+-]\d{2}:?\d{2})$/i.test(normalized)
    ? normalized
    : `${normalized}+05:00`;
  const parsed = Date.parse(withTz);
  if (Number.isFinite(parsed)) return parsed;
  const fallback = Date.parse(raw);
  return Number.isFinite(fallback) ? fallback : 0;
}

function formatAgeLabel(ageSeconds: number): string {
  if (ageSeconds < 5) return 'Just now';
  if (ageSeconds < 60) return `${ageSeconds}s ago`;
  const mins = Math.floor(ageSeconds / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m ago`;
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
  }, [map, focusedPin?.rider.id, focusedPin?.position.lat, focusedPin?.position.lng]);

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
  const speedRounded = Math.round(pin.speedKmh);

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={pin.position}
        onClick={onSelect}
        title={`${pin.rider.name} · ${speedRounded} km/h${
          pin.activeOrder ? ` · ${pin.activeOrder.orderNumber}` : ''
        }`}
      >
        <div
          className={`group relative flex items-center gap-1.5 rounded-full border-2 px-2.5 py-1 shadow-lg transition-transform cursor-pointer select-none ${
            isSelected
              ? 'scale-110 border-white bg-slate-950 text-white ring-2 ring-emerald-400'
              : pin.isStale
              ? 'border-white bg-amber-600 text-white hover:scale-105'
              : pin.isMoving
              ? 'border-white bg-emerald-600 text-white hover:scale-105'
              : 'border-white bg-blue-600 text-white hover:scale-105'
          }`}
        >
          <span className="relative flex h-2 w-2 shrink-0">
            {!pin.isStale && (
              <span className="absolute inline-flex h-full w-full rounded-full opacity-75 animate-ping bg-emerald-200" />
            )}
            <span
              className={`relative inline-flex h-2 w-2 rounded-full ${
                pin.isStale ? 'bg-amber-200' : 'bg-emerald-200'
              }`}
            />
          </span>
          <Bike className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
          <span className="text-[11px] font-bold tracking-tight whitespace-nowrap">
            {pin.rider.name}
          </span>
          <span className="rounded bg-black/25 px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums">
            {speedRounded} km/h
          </span>
        </div>
      </AdvancedMarker>

      {isSelected && marker && (
        <InfoWindow anchor={marker} onCloseClick={onClose} maxWidth={290}>
          <div className="p-1 text-slate-900 space-y-2 min-w-[230px]">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-1.5">
              <div>
                <div className="text-sm font-bold text-slate-950">{pin.rider.name}</div>
                <div className="font-mono text-[11px] text-slate-600">
                  {pin.rider.phone || 'On-duty Rider'}
                </div>
              </div>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                  pin.isStale
                    ? 'bg-amber-100 text-amber-800'
                    : pin.isMoving
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-blue-100 text-blue-800'
                }`}
              >
                {pin.isStale ? 'Stale Ping' : pin.isMoving ? 'Moving Live' : 'Live · Idle'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5 rounded bg-slate-100 p-2 font-mono text-[11px] text-slate-800">
              <div>
                <div className="text-[10px] text-slate-500">Speed</div>
                <div className="font-bold text-slate-950">{speedRounded} km/h</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">From Store</div>
                <div className="font-bold text-slate-950">
                  {pin.distanceFromStoreKm.toFixed(2)} km
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">Heading</div>
                <div className="font-semibold">{headingToCompass(pin.heading)}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">Signal / Battery</div>
                <div className="font-semibold">
                  {pin.accuracyM !== null ? `±${Math.round(pin.accuracyM)}m` : 'GPS'}
                  {pin.batteryPct !== null ? ` · ${pin.batteryPct}%` : ''}
                </div>
              </div>
            </div>

            {pin.activeOrder ? (
              <div className="space-y-1 text-xs border-t border-slate-200 pt-1.5">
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
              <span>
                {formatKarachiOrderTime(pin.recordedAt)} ({formatAgeLabel(pin.ageSeconds)})
              </span>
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
            Please check your internet connection or API key quota. Live rider GPS speed &amp; coordinates still update below.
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
  const [fitTrigger, setFitTrigger] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Tick every 5s so "Xs ago" relative ping age stays fresh
  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(t);
  }, []);

  // Index live GPS records by riderId
  const liveByRider = useMemo(() => {
    const dict: Record<number, RiderLocationRecord> = {};
    for (const loc of riderLocations) {
      dict[loc.riderId] = loc;
    }
    return dict;
  }, [riderLocations]);

  // Map each real rider to their newest active delivery order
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

  // Build real tracked rider pins ONLY from real riders + real GPS pings (never simulated)
  const trackedPins = useMemo<TrackedRiderPin[]>(() => {
    const activeRiders = riders.filter((r) => r.active);
    const list: TrackedRiderPin[] = [];

    for (const rider of activeRiders) {
      const live = liveByRider[rider.id];
      if (!live) continue;
      const pos = { lat: live.latitude, lng: live.longitude };
      const tsMs = parseTimestampMs(live.recordedAt);
      const ageSeconds = tsMs > 0 ? Math.max(0, Math.round((nowMs - tsMs) / 1000)) : 0;
      const speedKmh =
        live.speedKmh !== undefined && live.speedKmh !== null && Number.isFinite(live.speedKmh)
          ? Math.max(0, live.speedKmh)
          : 0;
      list.push({
        rider,
        position: pos,
        activeOrder: activeOrderByRider[rider.id],
        recordedAt: live.recordedAt,
        speedKmh,
        heading:
          live.heading !== undefined && live.heading !== null && Number.isFinite(live.heading)
            ? live.heading
            : null,
        accuracyM:
          live.accuracyM !== undefined && live.accuracyM !== null && Number.isFinite(live.accuracyM)
            ? live.accuracyM
            : null,
        batteryPct:
          live.batteryPct !== undefined && live.batteryPct !== null && Number.isFinite(live.batteryPct)
            ? live.batteryPct
            : null,
        distanceFromStoreKm: haversineKm(STORE_ORIGIN, pos),
        ageSeconds,
        isStale: ageSeconds > 180,
        isMoving: speedKmh >= 3,
      });
    }

    return list;
  }, [riders, liveByRider, activeOrderByRider, nowMs]);

  const focusedPin = useMemo(
    () => trackedPins.find((p) => p.rider.id === focusedRiderId) || null,
    [trackedPins, focusedRiderId]
  );

  const handleFitAll = useCallback(() => {
    onFocusRider(null);
    setFitTrigger((n) => n + 1);
  }, [onFocusRider]);

  const activeRiders = useMemo(() => riders.filter((r) => r.active), [riders]);
  const movingCount = trackedPins.filter((p) => p.isMoving && !p.isStale).length;

  return (
    <section className="surface-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-zinc-800 px-5 py-3.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200/70 dark:border-emerald-900/60 shrink-0">
            <Navigation className="h-4 w-4" strokeWidth={1.85} />
          </div>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100 leading-tight">
              Live Rider GPS Tracking &amp; Speed Telemetry
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 truncate">
              {trackedPins.length > 0
                ? `${trackedPins.length} real rider${trackedPins.length === 1 ? '' : 's'} reporting live GPS (${movingCount} moving) · Auto-syncing every 5s`
                : serverConnected
                ? activeRiders.length > 0
                  ? 'Auto-syncing every 5s from agha.pizza — waiting for Rider App GPS ping'
                  : 'No active riders in database yet — add a real rider below'
                : 'Sign in online with agha.pizza to receive live Rider App GPS & speed'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
            title="Refresh live GPS coordinates & speed from agha.pizza"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshingLocations ? 'animate-spin' : ''}`}
              strokeWidth={1.75}
            />
            <span>Refresh GPS</span>
          </button>
        </div>
      </div>

      {/* Explicit container height prevents collapse */}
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
              Set <code className="font-mono">VITE_GOOGLE_MAPS_API_KEY</code> in your environment to display the live Google Map. Live speed &amp; GPS telemetry still appear below.
            </p>
          </div>
        )}
      </div>

      {/* Real-time Rider Speed, Heading, Distance & Signal Telemetry Cards */}
      <div className="border-t border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 p-4 sm:px-5">
        {activeRiders.length === 0 ? (
          <div className="py-2 text-xs text-slate-500 dark:text-zinc-400">
            No active real riders found in database. Create a Rider in Manager Console or Riders Roster below.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {activeRiders.map((rider) => {
              const pin = trackedPins.find((p) => p.rider.id === rider.id);
              const activeOrd = activeOrderByRider[rider.id];
              const selected = focusedRiderId === rider.id;
              return (
                <button
                  key={rider.id}
                  type="button"
                  onClick={() => onFocusRider(rider.id)}
                  className={`flex flex-col gap-2.5 rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
                    selected
                      ? 'border-slate-900 dark:border-zinc-100 bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-950 shadow-sm'
                      : 'border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-800 dark:text-zinc-200 hover:border-slate-300 dark:hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Radio
                        className={`h-4 w-4 shrink-0 ${
                          pin
                            ? pin.isStale
                              ? 'text-amber-500'
                              : pin.isMoving
                              ? 'text-emerald-500'
                              : 'text-blue-500'
                            : 'text-slate-400'
                        }`}
                        strokeWidth={2}
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-bold truncate">{rider.name}</div>
                        <div
                          className={`font-mono text-[11px] truncate ${
                            selected ? 'opacity-80' : 'text-slate-500 dark:text-zinc-400'
                          }`}
                        >
                          {rider.phone || `Rider #${rider.id}`}
                        </div>
                      </div>
                    </div>

                    <span
                      className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums shrink-0 ${
                        pin
                          ? pin.isStale
                            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                            : pin.isMoving
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                          : 'bg-slate-200/70 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400'
                      }`}
                    >
                      {pin
                        ? pin.isStale
                          ? 'Stale GPS'
                          : pin.isMoving
                          ? 'Moving Live'
                          : 'Idle / Parked'
                        : 'No GPS Ping'}
                    </span>
                  </div>

                  {pin ? (
                    <div className="grid grid-cols-3 gap-2 border-t border-slate-200/60 dark:border-zinc-800/70 pt-2 font-mono text-[11px]">
                      <div className="flex items-center gap-1.5">
                        <Gauge className="h-3.5 w-3.5 shrink-0 opacity-75" strokeWidth={1.75} />
                        <div>
                          <div className="text-[10px] opacity-65">Speed</div>
                          <div className="font-bold tabular-nums">
                            {Math.round(pin.speedKmh)} km/h
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Compass className="h-3.5 w-3.5 shrink-0 opacity-75" strokeWidth={1.75} />
                        <div>
                          <div className="text-[10px] opacity-65">Heading</div>
                          <div className="font-semibold truncate">
                            {headingToCompass(pin.heading)}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 shrink-0 opacity-75" strokeWidth={1.75} />
                        <div>
                          <div className="text-[10px] opacity-65">Store Dist</div>
                          <div className="font-semibold tabular-nums">
                            {pin.distanceFromStoreKm.toFixed(2)} km
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div
                      className={`border-t border-slate-200/60 dark:border-zinc-800/70 pt-2 text-[11px] ${
                        selected ? 'opacity-80' : 'text-slate-500 dark:text-zinc-400'
                      }`}
                    >
                      Waiting for live GPS signal from Rider App...
                    </div>
                  )}

                  <div
                    className={`flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/60 dark:border-zinc-800/70 pt-2 font-mono text-[10.5px] ${
                      selected ? 'opacity-85' : 'text-slate-500 dark:text-zinc-400'
                    }`}
                  >
                    <span className="truncate">
                      {activeOrd
                        ? `${activeOrd.orderNumber} · ${activeOrd.status} · Rs. ${activeOrd.grandTotal.toLocaleString()}`
                        : 'Ready for delivery dispatch'}
                    </span>

                    {pin && (
                      <span className="inline-flex items-center gap-2 shrink-0 tabular-nums">
                        {pin.accuracyM !== null && (
                          <span>±{Math.round(pin.accuracyM)}m</span>
                        )}
                        {pin.batteryPct !== null && (
                          <span className="inline-flex items-center gap-0.5">
                            <Battery className="h-3 w-3" strokeWidth={1.75} />
                            {pin.batteryPct}%
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" strokeWidth={1.75} />
                          {formatAgeLabel(pin.ageSeconds)}
                        </span>
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
