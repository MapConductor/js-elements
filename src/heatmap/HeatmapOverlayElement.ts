import {
  LocalTileServer,
  OverlayCollector,
  TileScheme,
  TileServerRegistry,
  createGeoPoint,
  createRasterLayerState,
  type GeoPointInterface,
  type RasterLayerState,
} from '@mapconductor/js-sdk-core';
import {
  HeatmapCameraController,
  HeatmapGradient,
  HeatmapOverlayState,
  HeatmapPointState,
  HeatmapTileRenderer,
  type HeatmapGradientStop,
} from '@mapconductor/js-heatmap';
import {
  MapLayerElement,
  afterMoves,
  decodeParams,
  deferDisconnect,
  lazyState,
  type MapViewElement,
  type MapViewScope, withMapController } from '@mapconductor/js-elements';

/** What `<HeatmapOverlay>` writes: react-heatmap / vue-heatmap's props, the style as the initial state. */
export interface HeatmapOverlayParams {
  radiusPx?: number;
  opacity?: number;
  /** A HeatmapGradient, or its stops. */
  gradient?: HeatmapGradient | { stops: HeatmapGradientStop[] } | HeatmapGradientStop[];
  maxIntensity?: number | null;
  tileSize?: number;
  trackPointUpdates?: boolean;
}

/** Overlay element -> the collector its `<HeatmapPoint>` children join (vue-heatmap's provide/inject). */
const pointCollectors = new WeakMap<Element, OverlayCollector<HeatmapPointState>>();

function pointCollectorFor(overlay: Element): OverlayCollector<HeatmapPointState> {
  let collector = pointCollectors.get(overlay);
  if (!collector) {
    collector = new OverlayCollector<HeatmapPointState>();
    pointCollectors.set(overlay, collector);
  }
  return collector;
}

/** The overlay a point element belongs to: `overlay="id"`, else the enclosing `<mc-heatmap-overlay>`. */
function overlayOf(child: Element): Element | null {
  const id = child.getAttribute('overlay');
  if (id) return document.getElementById(id);
  return child.parentElement?.closest('mc-heatmap-overlay') ?? null;
}

function gradientOf(value: HeatmapOverlayParams['gradient']): HeatmapGradient | undefined {
  if (!value) return undefined;
  if (value instanceof HeatmapGradient) return value;
  return new HeatmapGradient([...(Array.isArray(value) ? value : value.stops)]);
}

/**
 * `<mc-heatmap-overlay>`: vue-heatmap's / react-heatmap's `HeatmapOverlay`,
 * same steps in the same order. The points are drawn into raster tiles by
 * js-heatmap's renderer, served by the in-page tile server and shown as one
 * RasterLayer; the renderer follows the camera's zoom through a
 * HeatmapCameraController registered on the map's controller.
 *
 * From a script: `.state = new HeatmapOverlayState({ ..., weightProvider })`,
 * `.points = [...]` (vue-heatmap's `points` prop), and `.refresh()` after
 * changing the state's fields in place.
 */
export class HeatmapOverlayElement extends MapLayerElement<HeatmapOverlayParams> {
  private overlayState: HeatmapOverlayState | null = null;
  private readonly groupId = `heatmap-${Math.random().toString(36).slice(2)}`;
  private renderer: HeatmapTileRenderer | null = null;
  private rasterState: RasterLayerState | null = null;
  private revision = 0;
  private tileServerReady = false;
  private shown = false;
  private collected: ReadonlyMap<string, HeatmapPointState> = new Map();
  private undo: (() => void)[] = [];
  private pointsValue: HeatmapPointState[] = [];

  get state(): HeatmapOverlayState {
    if (!this.overlayState) {
      const { tileSize: _t, trackPointUpdates: _u, gradient, ...style } = this.params;
      this.overlayState = new HeatmapOverlayState({ ...style, gradient: gradientOf(gradient) });
    }
    return this.overlayState;
  }
  set state(next: HeatmapOverlayState) {
    this.overlayState = next;
    this.refresh();
  }

  /** vue-heatmap's `points` prop: replaces the points (child `<HeatmapPoint>`s join the same collector). */
  get points(): HeatmapPointState[] { return this.pointsValue; }
  set points(next: HeatmapPointState[]) {
    this.pointsValue = next;
    pointCollectorFor(this).replaceAll([...next]);
  }

  private get tileSize(): number { return this.params.tileSize ?? HeatmapTileRenderer.DEFAULT_TILE_SIZE; }

  protected attach(scope: MapViewScope, map: MapViewElement): void {
    const tileServer = TileServerRegistry.get();
    const renderer = new HeatmapTileRenderer({ tileSize: this.tileSize });
    this.renderer = renderer;
    this.rasterState ??= createRasterLayerState({
      source: this.source(),
      debug: true,
      opacity: Math.max(0, Math.min(1, this.state.opacity)),
      visible: true,
      id: `heatmap-${this.groupId}`,
    });

    // ── Register tile server ──
    tileServer.register(this.groupId, renderer);
    // `/__tiles/` URLs resolve only while the tile service worker controls the page.
    if (LocalTileServer.isServiceWorkerSupported()) {
      tileServer.startServiceWorker('/tile-sw.js');
      void tileServer.waitForController().then(() => {
        if (this.renderer !== renderer) return;
        this.tileServerReady = true;
        this.refresh();
      });
    } else {
      this.tileServerReady = true;
    }

    // ── Camera zoom tracking ──
    // As an overlay controller it gets the map's camera changes (moves included),
    // like android-heatmap / ios-heatmap's HeatmapCameraController.
    const camera = new HeatmapCameraController(renderer);
    this.undo.push(withMapController(map, (controller) => {
      controller.registerOverlayController?.(camera);
      // The initial zoom comes from the state; later changes arrive as onCameraChanged.
      const initial = map.state.cameraPosition ?? null;
      if (initial) renderer.updateCameraZoom(initial.zoom);
      return () => controller.unregisterOverlayController?.(camera);
    }));

    // ── Points from the collector (children, `.points`) ──
    const collector = pointCollectorFor(this);
    this.undo.push(collector.subscribe((points) => {
      this.collected = points;
      this.refresh();
    }));
    // ── trackPointUpdates ──
    if (this.params.trackPointUpdates) {
      collector.setUpdateHandler(() => this.refresh());
      this.undo.push(() => collector.setUpdateHandler(null));
    }
    this.refresh(scope);
  }

  protected detach(scope: MapViewScope): void {
    if (this.shown && this.rasterState) scope.rasterLayerCollector.remove(this.rasterState.id);
    this.shown = false;
    for (const undo of this.undo.splice(0).reverse()) undo();
    TileServerRegistry.get().unregister(this.groupId);
    this.renderer = null;
    this.tileServerReady = false;
  }

  /** Redraws the tiles from the current points and the state's style. */
  refresh(scope: MapViewScope | null = this.scope): void {
    const renderer = this.renderer;
    const raster = this.rasterState;
    if (!renderer || !raster || !scope) return;
    const state = this.state;
    const weightProvider = state.weightProvider;
    const heatmapPoints = Array.from(this.collected.values()).flatMap((point) => {
      const weight = weightProvider(point);
      if (isNaN(weight) || weight <= 0) return [];
      return [{ position: point.position, weight }];
    });
    renderer.update({
      points: heatmapPoints,
      radiusPx: state.radiusPx,
      gradient: state.gradient,
      maxIntensity: state.maxIntensity,
    });
    raster.opacity = Math.max(0, Math.min(1, state.opacity));

    if (heatmapPoints.length === 0 || !this.tileServerReady) {
      if (this.shown) scope.rasterLayerCollector.remove(raster.id);
      this.shown = false;
      return;
    }
    // Every update gets a new tile URL, or tiles cached for the old points are served.
    this.revision += 1;
    raster.source = this.source();
    if (!this.shown) {
      scope.rasterLayerCollector.add(raster);
      this.shown = true;
    }
  }

  private source() {
    const tileSize = this.tileSize;
    return {
      type: 'UrlTemplate' as const,
      template: TileServerRegistry.get().urlTemplate({ routeId: this.groupId, tileSize, cacheKey: String(this.revision) }),
      tileSize,
      maxZoom: 22,
      scheme: TileScheme.XYZ,
    };
  }
}

// ─── <mc-heatmap-point> ──────────────────────────────────────────────────────

interface PointParams {
  position: GeoPointInterface;
  weight?: number;
}

const pointStates = new WeakMap<Element, HeatmapPointState>();

/** `<mc-heatmap-point>`: vue-heatmap's `HeatmapPoint`. A new `params` moves / reweighs it. */
export class HeatmapPointElement extends HTMLElement {
  static observedAttributes = ['params'];
  private collector: OverlayCollector<HeatmapPointState> | null = null;

  get state(): HeatmapPointState {
    return lazyState(pointStates, this, () => {
      const p = decodeParams<PointParams>(this.getAttribute('params'));
      return new HeatmapPointState({ position: createGeoPoint(p.position), weight: p.weight, id: this.id || null });
    });
  }
  set state(next: HeatmapPointState) {
    this.leave();
    pointStates.set(this, next);
    if (this.isConnected) this.join();
  }

  connectedCallback(): void { afterMoves(this, () => this.join()); }
  disconnectedCallback(): void { deferDisconnect(this, () => this.leave()); }

  attributeChangedCallback(_n: string, old: string | null, value: string | null): void {
    if (old === value || !pointStates.has(this)) return;
    const p = decodeParams<PointParams>(value);
    const s = this.state;
    s.position = createGeoPoint(p.position);
    s.weight = p.weight ?? 1.0;
  }

  private join(): void {
    const overlay = overlayOf(this);
    const collector = overlay ? pointCollectorFor(overlay) : null;
    if (collector === this.collector) return;
    this.leave();
    this.collector = collector;
    collector?.add(this.state);
  }

  private leave(): void {
    if (this.collector && pointStates.has(this)) this.collector.remove(this.state.id);
    this.collector = null;
  }
}

interface PointsParams {
  /** A block's `HeatmapPoints { states = [HeatmapPointState(…), …] }`. */
  states?: (PointParams & { id?: string })[];
}

/**
 * `<mc-heatmap-points>`: vue-heatmap's `HeatmapPoints` — `.states = [...]`
 * replaces them all. A block's points come in `params` (`{ states: [...] }`).
 */
export class HeatmapPointsElement extends HTMLElement {
  private collector: OverlayCollector<HeatmapPointState> | null = null;
  private pending: HeatmapPointState[] = [];
  /** A script assigned `.states`: they win over `params`. */
  private assigned = false;

  private static fromParams(params: string | null): HeatmapPointState[] {
    if (!params) return [];
    const { states = [] } = decodeParams<PointsParams>(params);
    return states.map((p) => new HeatmapPointState({ position: createGeoPoint(p.position), weight: p.weight, id: p.id ?? null }));
  }

  get states(): HeatmapPointState[] { return this.pending; }
  set states(next: HeatmapPointState[]) {
    this.assigned = true;
    this.pending = next;
    this.collector?.replaceAll([...next]);
  }

  connectedCallback(): void {
    if (!this.assigned) this.pending = HeatmapPointsElement.fromParams(this.getAttribute('params'));
    afterMoves(this, () => {
      const overlay = overlayOf(this);
      this.collector = overlay ? pointCollectorFor(overlay) : null;
      this.collector?.replaceAll([...this.pending]);
    });
  }
  disconnectedCallback(): void {
    deferDisconnect(this, () => {
      this.collector?.clear();
      this.collector = null;
    });
  }
}
