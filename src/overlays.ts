import {
  createCircleState,
  createGeoPoint,
  createGeoRectBounds,
  createGroundImageState,
  createMarkerState,
  createPolygonState,
  createPolylineState,
  createRasterLayerState,
  createRectangleState,
  unionHolesInPlace,
  DEFAULT_RASTER_LAYER_USER_AGENT,
  type CircleState,
  type GeoPoint,
  type GeoRectBounds,
  type GroundImageState,
  type MarkerState,
  type OverlayCollector,
  type PolygonState,
  type PolylineState,
  type RasterLayerState,
  type RectangleState,
  OwnedOverlays,
  boundsRing,
  syncMarkerState,
  syncCircleState,
  syncPolylineState,
  syncPolygonState,
} from '@mapconductor/js-sdk-core';
import { parseMarkerData } from '@mapconductor/js-map-dsl';
import { decodeParams } from './codec';
import { AddProgress } from './AddProgress';
import type { TileActivity } from '@mapconductor/js-sdk-core';
import { afterMoves, deferDisconnect, hostOf, lazyState, scopeFor, type MapViewScope } from './scope';

type Params = Record<string, any>;
type LatLng = { latitude: number; longitude: number; altitude?: number };

const point = (p: LatLng): GeoPoint => createGeoPoint(p);
const points = (ps: LatLng[]): GeoPoint[] => ps.map(point);
/** `{ southWest, northEast }` written as a literal, or a GeoRectBounds sent by the codec. */
const bounds = (b: { southWest: LatLng; northEast: LatLng }): GeoRectBounds =>
  createGeoRectBounds({ southWest: point(b.southWest), northEast: point(b.northEast) });

/**
 * One overlay type. `create` is the Vue `XxxFromProps` setup (defaults
 * included, so a prop left out means what it means there); `sync` is the
 * `syncXxxState` of `<Xxxs>`, used for a changed attribute too.
 */
export interface OverlayKind<S extends { id: string }, R extends { id: string } = S> {
  readonly collector: (scope: MapViewScope) => OverlayCollector<R>;
  readonly create: (params: Params) => S;
  readonly sync: (target: S, source: S) => void;
  /** What goes into the collector (a rectangle is drawn by its polygon). */
  readonly registered?: (state: S) => R;
  readonly beforeAdd?: (state: R) => void;
  /** Whose tile drawing `<Xxxs>`' onAddEnd waits for (as `useOverlayTileActivity` in Vue). */
  readonly tileActivity?: 'circle' | 'polyline' | 'polygon';
  /**
   * A block's `Markers { source = "./x.csv" }`: the states of the file's text,
   * each with the element's params (`params.source` is the file's URL).
   */
  readonly fromSource?: (text: string, params: Params, elementId: string) => S[];
}

// ------------------------------------------------------------------ kinds

export const markerKind: OverlayKind<MarkerState> = {
  collector: (s) => s.markerCollector,
  create: (p) => createMarkerState({
    position: point(p.position),
    id: p.id,
    zIndex: p.zIndex ?? null,
    clickable: p.clickable ?? true,
    draggable: p.draggable ?? false,
    icon: p.icon ?? null,
    animation: p.animation ?? null,
    extra: p.extra ?? null,
  }),
  sync: syncMarkerState,
  fromSource: (text, p, elementId) => {
    const { markers, skipped } = parseMarkerData(text, p.source);
    if (skipped) console.warn(`MapConductor: ${p.source}: ${skipped} without a coordinate were left out`);
    const ids = new Set<string>();
    return markers.map((m, i) => {
      // The file's id when it has one (an InfoBubble can name it), else by the row.
      const id = m.id !== null && !ids.has(m.id) ? m.id : `${elementId}-${i}`;
      ids.add(id);
      return markerKind.create({ ...p, id, position: m.position, extra: m.extra });
    });
  },
};

export const circleKind: OverlayKind<CircleState> = {
  collector: (s) => s.circleCollector,
  tileActivity: 'circle',
  create: (p) => createCircleState({
    center: point(p.center),
    radiusMeters: p.radiusMeters,
    id: p.id,
    strokeColor: p.strokeColor ?? '#FF0000',
    strokeWidth: p.strokeWidth ?? 1,
    fillColor: p.fillColor ?? 'rgba(255,255,255,0.5)',
    zIndex: p.zIndex ?? null,
    geodesic: p.geodesic ?? true,
    clickable: p.clickable ?? true,
    extra: p.extra ?? null,
  }),
  sync: syncCircleState,
};

export const polylineKind: OverlayKind<PolylineState> = {
  collector: (s) => s.polylineCollector,
  tileActivity: 'polyline',
  create: (p) => createPolylineState({
    points: p.points ? points(p.points) : (p.bounds ? boundsRing(bounds(p.bounds)) ?? [] : []),
    id: p.id,
    strokeColor: p.strokeColor ?? '#000000',
    strokeWidth: p.strokeWidth ?? 1,
    geodesic: p.geodesic ?? false,
    clickable: p.clickable ?? true,
    zIndex: p.zIndex ?? 0,
    extra: p.extra ?? null,
  }),
  sync: syncPolylineState,
};

const unionHoles = (state: PolygonState) => {
  if (state.holes.length > 1) unionHolesInPlace(state);
};

export const polygonKind: OverlayKind<PolygonState> = {
  collector: (s) => s.polygonCollector,
  tileActivity: 'polygon',
  create: (p) => createPolygonState({
    points: p.points ? points(p.points) : (p.bounds ? boundsRing(bounds(p.bounds)) ?? [] : []),
    holes: p.points ? (p.holes ?? []).map(points) : [],
    id: p.id,
    strokeColor: p.strokeColor ?? '#000000',
    strokeWidth: p.strokeWidth ?? 1,
    fillColor: p.fillColor ?? 'transparent',
    geodesic: p.geodesic ?? false,
    clickable: p.clickable ?? true,
    zIndex: p.zIndex ?? 0,
    extra: p.extra ?? null,
  }),
  sync: syncPolygonState,
  beforeAdd: unionHoles,
};

export const rectangleKind: OverlayKind<RectangleState, PolygonState> = {
  collector: (s) => s.polygonCollector,
  tileActivity: 'polygon',
  create: (p) => createRectangleState({
    bounds: bounds(p.bounds),
    id: p.id,
    strokeColor: p.strokeColor,
    strokeWidth: p.strokeWidth,
    fillColor: p.fillColor,
    clickable: p.clickable,
    zIndex: p.zIndex,
    extra: p.extra ?? null,
  }),
  sync: (t, s) => {
    t.bounds = s.bounds;
    if (t.strokeColor !== s.strokeColor) t.strokeColor = s.strokeColor;
    if (t.strokeWidth !== s.strokeWidth) t.strokeWidth = s.strokeWidth;
    if (t.fillColor !== s.fillColor) t.fillColor = s.fillColor;
    if (t.clickable !== s.clickable) t.clickable = s.clickable;
    if (t.zIndex !== s.zIndex) t.zIndex = s.zIndex;
    if (t.extra !== s.extra) t.extra = s.extra;
    if (t.onClick !== s.onClick) t.onClick = s.onClick;
  },
  registered: (state) => state.polygon,
};

export const groundImageKind: OverlayKind<GroundImageState> = {
  collector: (s) => s.groundImageCollector,
  create: (p) => createGroundImageState({
    bounds: bounds(p.bounds),
    imageUrl: p.imageUrl,
    opacity: p.opacity ?? 1.0,
    tileSize: p.tileSize,
    clickable: p.clickable ?? true,
    id: p.id,
    extra: p.extra ?? null,
  }),
  sync: (t, s) => {
    if (!t.bounds.equals(s.bounds)) t.bounds = s.bounds;
    if (t.imageUrl !== s.imageUrl) t.imageUrl = s.imageUrl;
    if (t.opacity !== s.opacity) t.opacity = s.opacity;
    if (t.tileSize !== s.tileSize) t.tileSize = s.tileSize;
    if (t.clickable !== s.clickable) t.clickable = s.clickable;
    if (t.extra !== s.extra) t.extra = s.extra;
    if (t.onClick !== s.onClick) t.onClick = s.onClick;
  },
};

export const rasterLayerKind: OverlayKind<RasterLayerState> = {
  collector: (s) => s.rasterLayerCollector,
  create: (p) => createRasterLayerState({
    source: p.source,
    opacity: p.opacity ?? 1.0,
    visible: p.visible ?? true,
    zIndex: p.zIndex ?? 0,
    userAgent: p.userAgent ?? DEFAULT_RASTER_LAYER_USER_AGENT,
    id: p.id,
    extraHeaders: p.extraHeaders ?? null,
    debug: p.debug ?? false,
  }),
  sync: (t, s) => {
    if (JSON.stringify(t.source) !== JSON.stringify(s.source)) t.source = s.source;
    if (t.opacity !== s.opacity) t.opacity = s.opacity;
    if (t.visible !== s.visible) t.visible = s.visible;
    if (t.zIndex !== s.zIndex) t.zIndex = s.zIndex;
    if (t.userAgent !== s.userAgent) t.userAgent = s.userAgent;
    if (t.extraHeaders !== s.extraHeaders) t.extraHeaders = s.extraHeaders;
    if (t.debug !== s.debug) t.debug = s.debug;
  },
};

// --------------------------------------------------------- single overlay

/**
 * `<mc-marker>`, `<mc-circle>`, ...: Android's `Marker(state)` / `Circle(state)`.
 * Joins its map's scope while it is in the document. The state is built from
 * the `params` attribute on first use, so a page script can take it with
 * `getMarkerState(id)` whether or not the element has been upgraded yet;
 * `el.state = other` swaps in a state the script owns (`Marker(state)`).
 * A new `params` value is a prop change: it is synced into the same state.
 */
export function defineOverlayElement<S extends { id: string }, R extends { id: string }>(kind: OverlayKind<S, R>) {
  const states = new WeakMap<Element, S>();
  const stateOf = (el: Element): S => lazyState(states, el, () => {
    const params = decodeParams<Params>(el.getAttribute('params'));
    if (params.id == null && el.id) params.id = el.id;
    return kind.create(params);
  });
  const registered = (s: S): R => (kind.registered ? kind.registered(s) : (s as unknown as R));

  class OverlayElement extends HTMLElement {
    static observedAttributes = ['params'];
    private scope: MapViewScope | null = null;
    private added: R | null = null;

    get state(): S { return stateOf(this); }
    set state(next: S) {
      this.detach();
      states.set(this, next);
      if (this.isConnected) this.connect();
    }

    connectedCallback(): void { afterMoves(this, () => this.connect()); }
    disconnectedCallback(): void { deferDisconnect(this, () => this.detach()); }

    attributeChangedCallback(_name: string, old: string | null, value: string | null): void {
      if (old === value || !states.has(this)) return;
      const params = decodeParams<Params>(value);
      const current = this.state;
      params.id = current.id;
      kind.sync(current, kind.create(params));
    }

    private connect(): void {
      const host = hostOf(this);
      const scope = host ? scopeFor(host) : null;
      if (scope === this.scope && this.added) return; // moved within the same map
      this.detach();
      if (!scope) return;
      const item = registered(this.state);
      kind.beforeAdd?.(item);
      kind.collector(scope).add(item);
      this.scope = scope;
      this.added = item;
    }

    private detach(): void {
      if (this.scope && this.added) kind.collector(this.scope).remove(this.added.id);
      this.scope = null;
      this.added = null;
    }
  }
  return { element: OverlayElement, stateOf };
}

// ------------------------------------------------------------ collections

/**
 * `<mc-markers>`, `<mc-circles>`, ...: Android's `Markers(states)`, without one
 * element per overlay. Initial states come from a `<script type="application/json">`
 * child (what `<Markers states={...}>` writes); a page script assigns
 * `el.states = [...]` (states it created) afterwards. Only this element's ids
 * are added and removed, so several can share a map.
 */
export function defineCollectionElement<S extends { id: string }, R extends { id: string }>(kind: OverlayKind<S, R>) {
  const registered = (s: S): R => (kind.registered ? kind.registered(s) : (s as unknown as R));
  // R-level sync: for a rectangle, sync the rectangle and keep its polygon registered.
  const byRegistered = new WeakMap<R, S>();

  return class CollectionElement extends HTMLElement {
    private owned: OwnedOverlays<R> | null = null;
    private scope: MapViewScope | null = null;
    private host: Element | null = null;
    private addStart: ((total: number) => void) | null = null;
    private addProgressCb: ((added: number, total: number) => void) | null = null;
    private addEnd: ((total: number) => void) | null = null;
    private readonly progress = new AddProgress(() => ({
      onAddStart: this.addStart ?? undefined,
      onAddProgress: this.addProgressCb ?? undefined,
      onAddEnd: this.addEnd ?? undefined,
    }));
    private readonly onMapReady = () => this.refreshProgress();

    /** `onAddStart` / `onAddProgress` / `onAddEnd` of `<Markers>` in React / Vue. */
    get onAddStart() { return this.addStart; }
    set onAddStart(fn: ((total: number) => void) | null) { this.addStart = fn; this.refreshProgress(); }
    get onAddProgress() { return this.addProgressCb; }
    set onAddProgress(fn: ((added: number, total: number) => void) | null) { this.addProgressCb = fn; this.refreshProgress(); }
    get onAddEnd() { return this.addEnd; }
    set onAddEnd(fn: ((total: number) => void) | null) { this.addEnd = fn; this.refreshProgress(); }

    private refreshProgress(): void {
      const map = this.host as (Element & { overlayTileActivity?(kind: string): TileActivity | null }) | null;
      const activity = kind.tileActivity && map?.overlayTileActivity ? map.overlayTileActivity(kind.tileActivity) : null;
      this.progress.refresh(this.scope ? activity : null);
    }
    private pending: Iterable<S> | null = null;
    /** Ids already added, so holes are unioned once, before the first add (as in Vue). */
    private known = new Set<string>();

    get states(): Iterable<S> { return this.pending ?? []; }
    set states(states: Iterable<S>) {
      this.pending = states;
      this.byId = null;
      this.apply();
    }

    private handlerSet: Record<string, unknown> = {};
    /**
     * Event handlers every state gets (`onClick`, ...), those a file brings
     * later too: a block's `Markers { onClick { marker -> … } }`.
     */
    get handlers(): Record<string, unknown> { return this.handlerSet; }
    set handlers(handlers: Record<string, unknown>) {
      this.handlerSet = handlers;
      for (const state of this.pending ?? []) Object.assign(state, handlers);
    }

    private byId: Map<string, S> | null = null;
    /** The state with `id` (an InfoBubble anchored to one of these markers). */
    stateById(id: string): S | null {
      if (!this.byId) this.byId = new Map([...(this.pending ?? [])].map((s) => [s.id, s]));
      return this.byId.get(id) ?? null;
    }

    private loadStarted = false;
    /** A block's `source`: the file's states, unless a script has set states meanwhile. */
    private load(): void {
      const params = decodeParams<Params | null>(this.getAttribute('params'));
      if (this.loadStarted || !params?.source || !kind.fromSource) return;
      this.loadStarted = true;
      const source = String(params.source);
      fetch(source)
        .then((res) => {
          if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
          return res.text();
        })
        .then((text) => {
          if (!this.pending) this.states = kind.fromSource!(text, params, this.id);
        })
        .catch((e) => console.error(`MapConductor: <${this.localName} id="${this.id}">: ${source}: ${e instanceof Error ? e.message : e}`));
    }

    connectedCallback(): void { afterMoves(this, () => this.connect()); }
    disconnectedCallback(): void {
      deferDisconnect(this, () => {
        this.owned?.clear();
        this.owned = null;
        this.scope = null;
        this.known.clear();
        this.host?.removeEventListener('mc-map-ready', this.onMapReady);
        this.host = null;
        this.progress.dispose();
      });
    }

    private connect(): void {
      const host = hostOf(this);
      const scope = host ? scopeFor(host) : null;
      if (scope === this.scope && this.owned) return;
      this.owned?.clear();
      this.known.clear();
      this.host?.removeEventListener('mc-map-ready', this.onMapReady);
      this.host = host;
      host?.addEventListener('mc-map-ready', this.onMapReady);
      this.scope = scope;
      this.owned = scope
        ? new OwnedOverlays<R>(kind.collector(scope), (target, source) => {
            const t = byRegistered.get(target);
            const s = byRegistered.get(source);
            if (t && s) kind.sync(t, s);
          })
        : null;
      if (!this.pending) {
        const json = this.querySelector(':scope > script[type="application/json"]')?.textContent;
        if (json) this.pending = decodeParams<Params[]>(json).map((p) => kind.create(p));
        else this.load();
      }
      this.refreshProgress();
      this.apply();
    }

    private apply(): void {
      if (!this.owned || !this.pending) return;
      const items: R[] = [];
      const ids = new Set<string>();
      for (const state of this.pending) {
        Object.assign(state, this.handlerSet);
        const item = registered(state);
        byRegistered.set(item, state);
        if (!this.known.has(item.id)) kind.beforeAdd?.(item);
        ids.add(item.id);
        items.push(item);
      }
      const { added, removedIds } = this.owned.set(items);
      this.known = ids;
      this.progress.track(added, removedIds, this.owned.size);
    }
  };
}
