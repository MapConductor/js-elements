import {
  ColorDefaultIcon,
  CollectorMarkerOverlayRenderer,
  ImageIcon,
  MarkerRenderingSupportKey,
  StrategyMarkerController,
  createPolylineState,
  type MapViewControllerInterface,
  type MarkerState,
} from '@mapconductor/js-sdk-core';
import { clusterIconProviderOf, type ClusterIconSpec, type ClusterIconStep } from '@mapconductor/js-map-dsl';
import {
  DEFAULT_ICON_PROVIDER,
  MarkerClusterStrategy,
  buildHullPolygonStates,
  type ClusterIconProvider,
  type ClusterIconProviderWithTurn,
  type MarkerCluster,
  type MarkerClusterDebugInfo,
} from '@mapconductor/js-marker-clustering';
import { MapLayerElement, scopeFor, type MapViewElement, type MapViewScope, withMapController } from '@mapconductor/js-elements';

/** Leg polyline defaults, matching `MarkerClusterGroupState` on Android. */
export const DEFAULT_SPIDERFY_LEG_COLOR = '#666666';
export const DEFAULT_SPIDERFY_LEG_WIDTH = 1.5;

/**
 * What `<MarkerClusterGroup>` writes: vue-marker-clustering's props without the
 * functions and `markers` (a script sets those on the element).
 */
export interface MarkerClusterGroupParams {
  trackMarkerUpdates?: boolean;
  clusterRadiusPx?: number;
  minClusterSize?: number;
  expandMargin?: number;
  spiderfyMinZoom?: number;
  spiderfyMarkerSizePx?: number;
  spiderfyMarkerMarginPx?: number;
  spiderfyLegColor?: string;
  spiderfyLegWidth?: number;
  enableZoomAnimation?: boolean;
  enablePanAnimation?: boolean;
  zoomAnimationDurationMillis?: number;
  debugHullPolygons?: boolean;
  cameraIdleDebounceMillis?: number;
  tileSize?: number;
  /**
   * A block's `clusterIcons = [ClusterIcon(minCount, icon), …]`: the icon by
   * the number of markers. A `clusterIconProvider` set from a script wins.
   */
  clusterIcons?: ClusterIconStep[];
}

/** js-sdk-core's icon for a step of `clusterIcons`. */
function iconOf(spec: ClusterIconSpec) {
  return spec.kind === 'ImageIcon' ? new ImageIcon(spec.imageUrl, spec.options) : new ColorDefaultIcon(spec.options);
}

/** The options that re-create the strategy (the Android Composable's `remember` keys). */
export interface MarkerClusterGroupOptions extends Omit<MarkerClusterGroupParams, 'trackMarkerUpdates' | 'debugHullPolygons' | 'clusterIcons'> {
  clusterIconProvider?: ClusterIconProvider;
  clusterIconProviderWithTurn?: ClusterIconProviderWithTurn | null;
  onClusterClick?: ((cluster: MarkerCluster) => void) | null;
  prepareExpand?: (appearing: MarkerState[]) => Promise<void>;
  onSpiderfyChange?: (open: boolean) => void;
}

interface Pipeline {
  strategy: MarkerClusterStrategy;
  undo: (() => void)[];
}

/**
 * `<mc-marker-cluster-group>`: vue-marker-clustering's / react-marker-clustering's
 * `MarkerClusterGroup`, same steps in the same order. It owns no clustering
 * logic: it builds a `MarkerClusterStrategy`, gets a renderer and an event
 * controller from the map's MarkerRenderingSupport, registers the
 * `StrategyMarkerController` as an overlay controller (so camera changes reach
 * it, moves included), feeds it markers, and mirrors the strategy's debug hulls
 * and spiderfy legs into the map's polygon / polyline collectors.
 *
 * The element is a map scope of its own (the server writes `data-mc-map` on
 * it, Vue's `provideMapViewScope(localScope)`): `<Marker>` / `<Markers>` inside
 * it, or written elsewhere with `map="<group id>"`, are clustered instead of
 * drawn. From a script: `.markers = [...]`, the callbacks
 * (`.clusterIconProvider`, `.onClusterClick`, ...), `.debugHullPolygons`, and
 * `.options` for the rest. A changed option re-creates the strategy, as a
 * changed prop does in Vue / React.
 */
export class MarkerClusterGroupElement extends MapLayerElement<MarkerClusterGroupParams> {
  private optionsValue: MarkerClusterGroupOptions | null = null;
  private debugValue: boolean | null = null;
  private markersValue: MarkerState[] = [];
  private propMarkerIds = new Set<string>();
  private hullPolygonIds = new Set<string>();
  private legPolylineIds = new Set<string>();
  private controller: MapViewControllerInterface | null = null;
  private pipeline: Pipeline | null = null;
  private hullUndo: (() => void)[] = [];
  private undoController: (() => void) | null = null;
  private rebuildQueued = false;

  /** The scope `<Marker>`s inside (or `map="<this id>"`) write to. */
  private get localScope(): MapViewScope { return scopeFor(this); }

  // ── props a script sets ──────────────────────────────────────────────────

  /** The markers to cluster. Combines with `<Marker>` children (both feed the same collector). */
  get markers(): MarkerState[] { return this.markersValue; }
  set markers(next: MarkerState[]) {
    this.markersValue = next;
    const nextIds = new Set(next.map((state) => state.id));
    const removeIds = [...this.propMarkerIds].filter((id) => !nextIds.has(id));
    if (next.length === 0 && removeIds.length === 0) return;
    this.propMarkerIds = nextIds;
    this.localScope.markerCollector.applyDiff([...next], removeIds);
  }

  /** All strategy options. Assigning re-creates the strategy. */
  get options(): MarkerClusterGroupOptions {
    if (!this.optionsValue) {
      const { trackMarkerUpdates: _t, debugHullPolygons: _d, clusterIcons, ...options } = this.params;
      this.optionsValue = clusterIcons?.length
        ? { ...options, clusterIconProvider: clusterIconProviderOf(clusterIcons, iconOf, DEFAULT_ICON_PROVIDER) }
        : options;
    }
    return this.optionsValue;
  }
  set options(next: MarkerClusterGroupOptions) {
    this.optionsValue = { ...next };
    this.queueRebuild();
  }

  get clusterIconProvider() { return this.options.clusterIconProvider; }
  set clusterIconProvider(value: ClusterIconProvider | undefined) { this.setOption('clusterIconProvider', value); }
  get clusterIconProviderWithTurn() { return this.options.clusterIconProviderWithTurn; }
  set clusterIconProviderWithTurn(value: ClusterIconProviderWithTurn | null | undefined) { this.setOption('clusterIconProviderWithTurn', value); }
  get onClusterClick() { return this.options.onClusterClick; }
  set onClusterClick(value: ((cluster: MarkerCluster) => void) | null | undefined) { this.setOption('onClusterClick', value); }
  get prepareExpand() { return this.options.prepareExpand; }
  set prepareExpand(value: ((appearing: MarkerState[]) => Promise<void>) | undefined) { this.setOption('prepareExpand', value); }
  get onSpiderfyChange() { return this.options.onSpiderfyChange; }
  set onSpiderfyChange(value: ((open: boolean) => void) | undefined) { this.setOption('onSpiderfyChange', value); }

  /** Draw the clusters' convex hulls (debug). Does not re-create the strategy. */
  get debugHullPolygons(): boolean { return this.debugValue ?? this.params.debugHullPolygons ?? false; }
  set debugHullPolygons(value: boolean) {
    if (value === this.debugHullPolygons) return;
    this.debugValue = value;
    if (this.pipeline) this.wireHulls(this.pipeline.strategy);
  }

  /** The current strategy (null while not on a map). */
  get strategy(): MarkerClusterStrategy | null { return this.pipeline?.strategy ?? null; }

  private setOption<K extends keyof MarkerClusterGroupOptions>(key: K, value: MarkerClusterGroupOptions[K]): void {
    if (this.options[key] === value) return;
    this.optionsValue = { ...this.options, [key]: value };
    this.queueRebuild();
  }

  /** Option changes made together (callbacks and markers in one script turn) re-create the strategy once. */
  private queueRebuild(): void {
    if (!this.pipeline) return;
    // The old strategy goes now, so markers assigned in the same turn are not clustered twice.
    this.teardown();
    if (this.rebuildQueued) return;
    this.rebuildQueued = true;
    queueMicrotask(() => {
      this.rebuildQueued = false;
      this.build();
    });
  }

  // ── MapLayerElement ──────────────────────────────────────────────────────

  protected attach(_scope: MapViewScope, map: MapViewElement): void {
    this.undoController = withMapController(map, (controller) => {
      this.controller = controller;
      this.build();
      return () => {
        this.teardown();
        this.controller = null;
      };
    });
  }

  protected detach(): void {
    this.undoController?.();
    this.undoController = null;
  }

  // ── the Vue component's watchers, in order ───────────────────────────────

  private build(): void {
    const controller = this.controller;
    const map = this.mapElement;
    const parentScope = this.scope;
    if (!controller || !map || !parentScope || this.pipeline) return;
    const options = this.options;
    const local = this.localScope;
    const trackMarkerUpdates = this.params.trackMarkerUpdates ?? true;
    const legColor = options.spiderfyLegColor ?? DEFAULT_SPIDERFY_LEG_COLOR;
    const legWidth = options.spiderfyLegWidth ?? DEFAULT_SPIDERFY_LEG_WIDTH;

    // The renderer comes from the provider, as android-sdk's MarkerRenderingGroup
    // resolves it through LocalMapServiceRegistry.
    const support = map.state.serviceRegistry.get(MarkerRenderingSupportKey);
    if (!support) return;
    const strategy = new MarkerClusterStrategy({
      clusterRadiusPx: options.clusterRadiusPx,
      minClusterSize: options.minClusterSize,
      expandMargin: options.expandMargin,
      clusterIconProvider: options.clusterIconProvider,
      clusterIconProviderWithTurn: options.clusterIconProviderWithTurn,
      onClusterClick: options.onClusterClick,
      prepareExpand: options.prepareExpand,
      spiderfyMinZoom: options.spiderfyMinZoom,
      spiderfyMarkerSizePx: options.spiderfyMarkerSizePx,
      spiderfyMarkerMarginPx: options.spiderfyMarkerMarginPx,
      onSpiderfyChange: options.onSpiderfyChange,
      enableZoomAnimation: options.enableZoomAnimation,
      enablePanAnimation: options.enablePanAnimation,
      zoomAnimationDurationMillis: options.zoomAnimationDurationMillis,
      cameraIdleDebounceMillis: options.cameraIdleDebounceMillis,
      tileSize: options.tileSize,
    });
    const renderer = support.createMarkerRenderer(strategy);
    const markerController = new StrategyMarkerController<MarkerState>({ strategy, renderer });
    const pipeline: Pipeline = { strategy, undo: [] };
    this.pipeline = pipeline;

    // The event controller is the provider's too, registered back with it (the 2 steps of MarkerRenderingGroup).
    support.registerMarkerEventController(support.createMarkerEventController(markerController, renderer));

    // ── Camera subscription ──
    // As an overlay controller it gets every camera change (moves included),
    // as android-sdk's MarkerClusterGroup does with registerOverlayController.
    controller.registerOverlayController?.(markerController);
    // The first clustering pass: the current camera, once, from the state.
    const initial = map.state.cameraPosition ?? null;
    if (initial) void markerController.onCameraChanged(initial);
    pipeline.undo.push(() => controller.unregisterOverlayController?.(markerController));

    // ── Single feed into the controller ──
    pipeline.undo.push(local.markerCollector.subscribe((markerMap) => {
      void markerController.add([...markerMap.values()]);
    }));

    if (trackMarkerUpdates) {
      // Subscribing to a state replays its fingerprint, which is not an edit:
      // forwarding it would pin each marker as "individual" before the batch add.
      // Only a marker the strategy already tracks can have genuinely changed.
      local.markerCollector.setUpdateHandler((state) => {
        if (!strategy.hasSourceMarker(state.id)) return;
        void markerController.update(state);
      });
      pipeline.undo.push(() => local.markerCollector.setUpdateHandler(null));
    }

    // ── Debug hull polygons ──
    this.wireHulls(strategy);

    // ── Spiderfy leg polylines ──
    pipeline.undo.push(strategy.spiderfyLegsFlow.subscribe((legs) => {
      const nextStates = legs.map((leg) => createPolylineState({
        id: leg.id,
        points: [leg.start, leg.end],
        strokeColor: legColor,
        strokeWidth: legWidth,
        geodesic: false,
      }));
      const nextIds = new Set(nextStates.map((state) => state.id));
      const removeIds = [...this.legPolylineIds].filter((id) => !nextIds.has(id));
      if (nextStates.length === 0 && removeIds.length === 0) return;
      parentScope.polylineCollector.applyDiff(nextStates, removeIds);
      this.legPolylineIds = nextIds;
    }));

    // ── Teardown (React's effect cleanup on [renderer, strategy]) ──
    pipeline.undo.push(() => {
      // A collector-backed renderer takes back the markers it wrote; a provider's
      // own renderer is the provider's to clean up.
      if (renderer instanceof CollectorMarkerOverlayRenderer) renderer.reset();
      parentScope.polygonCollector.applyDiff([], this.hullPolygonIds);
      parentScope.polylineCollector.applyDiff([], this.legPolylineIds);
      this.hullPolygonIds = new Set();
      this.legPolylineIds = new Set();
      strategy.clear();
    });
  }

  /** The three `[strategy, debugHullPolygons]` watchers. */
  private wireHulls(strategy: MarkerClusterStrategy): void {
    for (const undo of this.hullUndo.splice(0).reverse()) undo();
    const parentScope = this.scope;
    if (!parentScope) return;
    const debug = this.debugHullPolygons;
    const syncHullPolygons = (debugInfos: MarkerClusterDebugInfo[]) => {
      const nextStates = debug ? buildHullPolygonStates(debugInfos) : [];
      const nextIds = new Set(nextStates.map((state) => state.id));
      const removeIds = [...this.hullPolygonIds].filter((id) => !nextIds.has(id));
      if (nextStates.length === 0 && removeIds.length === 0) return;
      parentScope.polygonCollector.applyDiff(nextStates, removeIds);
      this.hullPolygonIds = nextIds;
    };
    // A fresh recompute, so the hulls follow the current camera, not the coverage cache.
    if (debug) strategy.forceRender();
    this.hullUndo.push(strategy.debugInfoFlow.subscribe(syncHullPolygons));
    if (debug) {
      // Commit polygons before the markers animate, so the two cannot race.
      strategy.onBeforeAnimation = (debugInfos) => { syncHullPolygons(debugInfos); };
      this.hullUndo.push(() => { strategy.onBeforeAnimation = null; });
    } else {
      strategy.onBeforeAnimation = null;
    }
  }

  private teardown(): void {
    const pipeline = this.pipeline;
    if (!pipeline) return;
    this.pipeline = null;
    for (const undo of this.hullUndo.splice(0).reverse()) undo();
    for (const undo of pipeline.undo.splice(0).reverse()) undo();
  }
}
