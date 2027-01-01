import {
  LocalTileServer,
  type GeoPointInterface,
  OverlayCollector,
  TileScheme,
  TileServerRegistry,
  createRasterLayerState,
  type RasterLayerState,
} from '@mapconductor/js-sdk-core';
import {
  KMLDefaults,
  KMLFeatureState,
  KMLLayerState,
  KMLTileRenderer,
  type KMLFeatureData,
  KMLParser,
} from '@mapconductor/js-kml';
import {
  MapLayerElement,
  afterMoves,
  decodeParams,
  deferDisconnect,
  lazyState,
  type MapViewScope,
} from '@mapconductor/js-elements';

/** What `<KMLLayer>` writes: react-kml / vue-kml's props, the layer style as initial state. */
export interface KMLLayerParams {
  features?: KMLFeatureData[];
  /** A KML file to fetch and parse, when `features` is not given (a ```mapconductor block's `source`). */
  source?: string;
  tileSize?: number;
  trackFeatureUpdates?: boolean;
  opacity?: number;
  strokeColor?: number;
  fillColor?: number;
  strokeWidth?: number;
  pointRadius?: number;
  visible?: boolean;
  minZoom?: number;
  maxZoom?: number;
}

const EMPTY: KMLFeatureData[] = [];
/** Layer element -> the collector its `<KMLFeature>` children join (vue-kml's provide/inject). */
const featureCollectors = new WeakMap<Element, OverlayCollector<KMLFeatureState>>();

function featureCollectorFor(layer: Element): OverlayCollector<KMLFeatureState> {
  let collector = featureCollectors.get(layer);
  if (!collector) {
    collector = new OverlayCollector<KMLFeatureState>();
    featureCollectors.set(layer, collector);
  }
  return collector;
}

/** The layer a feature element belongs to: `layer="id"`, else the enclosing `<mc-kml-layer>`. */
function layerOf(child: Element): Element | null {
  const id = child.getAttribute('layer');
  if (id) return document.getElementById(id);
  return child.parentElement?.closest('mc-kml-layer') ?? null;
}

/**
 * `<mc-kml-layer>`: vue-kml's / react-kml's `KMLLayer`. The
 * features are drawn into raster tiles by js-kml's renderer, served by the
 * in-page tile server, and shown as one RasterLayer on the map. Features
 * usually come from `KMLParser.parse(text)` (placemark styles included).
 *
 * From a script: `.state = new KMLLayerState({ ..., onClick })` (the
 * state's style and callbacks), `.features = [...]`, and `.refresh()` after
 * changing the state's fields in place (React re-reads them on render, Vue
 * watches them; a plain object here has no way to say it changed).
 */
export class KMLLayerElement extends MapLayerElement<KMLLayerParams> {
  private layerState: KMLLayerState | null = null;
  private featureData: KMLFeatureData[] | null = null;
  private readonly groupId = `kml-${Math.random().toString(36).slice(2)}`;
  private renderer: KMLTileRenderer | null = null;
  private rasterState: RasterLayerState | null = null;
  private renderRevision = 0;
  private tileServerReady = false;
  private shown = false;
  private unsubscribe: (() => void) | null = null;
  private dynamicFeatures: ReadonlyMap<string, KMLFeatureState> = new Map();
  /** The features of `params.source`, once fetched. */
  private sourceFeatures: { url: string; features: KMLFeatureData[] } | null = null;
  private sourceLoading: string | null = null;

  get state(): KMLLayerState {
    if (!this.layerState) {
      const { features: _f, source: _s, tileSize: _t, trackFeatureUpdates: _u, ...style } = this.params;
      this.layerState = new KMLLayerState(style);
    }
    return this.layerState;
  }
  set state(next: KMLLayerState) {
    if (this.layerState && this.layerState !== next) this.layerState.renderer = null;
    this.layerState = next;
    if (this.renderer) next.renderer = this.renderer;
    this.refresh();
  }

  get features(): KMLFeatureData[] {
    if (this.featureData) return this.featureData;
    if (this.params.features) return this.params.features;
    const url = this.params.source;
    if (!url) return EMPTY;
    if (this.sourceFeatures?.url === url) return this.sourceFeatures.features;
    this.loadSource(url);
    return EMPTY;
  }
  set features(next: KMLFeatureData[]) {
    this.featureData = next;
    this.refresh();
  }

  /**
   * Hit-tests a map click against the features (`state.processClick`, 10 px
   * as the samples use). True, and the state's onClick has run, when one was hit.
   * What a ```mapconductor block's `onClick { feature, position -> … }` uses.
   */
  processMapClick(point: GeoPointInterface): boolean {
    const zoom = this.mapState?.cameraPosition.zoom;
    return this.state.processClick(point, zoom === undefined ? undefined : 10, zoom);
  }

  private loadSource(url: string): void {
    if (this.sourceLoading === url) return;
    this.sourceLoading = url;
    this.layerState?.onLoadStart?.();
    void fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
        return res.text();
      })
      .then((text) => {
        if (this.sourceLoading !== url) return;
        this.sourceFeatures = { url, features: KMLParser.parse(text) };
        this.layerState?.onLoadComplete?.(null);
        this.refresh();
      })
      .catch((e: unknown) => {
        console.error('MapConductor: KMLLayer source', e);
        this.layerState?.onLoadComplete?.(e instanceof Error ? e : new Error(String(e)));
      })
      .finally(() => {
        if (this.sourceLoading === url) this.sourceLoading = null;
      });
  }

  private get tileSize(): number { return this.params.tileSize ?? KMLDefaults.DEFAULT_TILE_SIZE; }

  protected attach(scope: MapViewScope): void {
    const tileServer = TileServerRegistry.get();
    const renderer = new KMLTileRenderer({ tileSize: this.tileSize });
    this.renderer = renderer;
    this.state.renderer = renderer;
    tileServer.register(this.groupId, renderer);
    this.rasterState ??= createRasterLayerState({
      source: this.source(tileServer, 0),
      opacity: Math.max(0, Math.min(1, this.state.opacity)),
      visible: this.state.visible,
      id: `kml-${this.groupId}`,
    });

    const collector = featureCollectorFor(this);
    this.unsubscribe = collector.subscribe((map) => {
      this.dynamicFeatures = map;
      this.refresh();
    });
    if (this.params.trackFeatureUpdates) collector.setUpdateHandler(() => this.refresh());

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
    this.refresh(scope);
  }

  protected detach(scope: MapViewScope): void {
    if (this.shown && this.rasterState) scope.rasterLayerCollector.remove(this.rasterState.id);
    this.shown = false;
    this.unsubscribe?.();
    this.unsubscribe = null;
    featureCollectorFor(this).setUpdateHandler(null);
    TileServerRegistry.get().unregister(this.groupId);
    if (this.layerState) this.layerState.renderer = null;
    this.renderer = null;
    this.tileServerReady = false;
  }

  /** Redraws the tiles from the current features and the state's style. */
  refresh(scope: MapViewScope | null = this.scope): void {
    const renderer = this.renderer;
    const raster = this.rasterState;
    if (!renderer || !raster || !scope) return;
    const state = this.state;
    const staticFeatures = this.features;
    const dynamicFeatures = Array.from(this.dynamicFeatures.values());
    renderer.update(staticFeatures, dynamicFeatures, {
      strokeColor: state.strokeColor,
      fillColor: state.fillColor,
      strokeWidth: state.strokeWidth,
      pointRadius: state.pointRadius,
    });
    // Every update gets a new tile URL, or tiles cached for the old data are served.
    // (vue-kml / react-kml key only on child-feature changes; a new `features`
    // array or style would be served the old tiles, so this follows the GeoJSON layer.)
    this.renderRevision += 1;
    raster.opacity = Math.max(0, Math.min(1, state.opacity));
    raster.visible = state.visible;

    const empty = staticFeatures.length === 0 && dynamicFeatures.length === 0;
    if (empty || !this.tileServerReady) {
      if (this.shown) scope.rasterLayerCollector.remove(raster.id);
      this.shown = false;
      return;
    }
    raster.source = this.source(TileServerRegistry.get(), this.renderRevision);
    if (!this.shown) {
      scope.rasterLayerCollector.add(raster);
      this.shown = true;
    }
  }

  private source(tileServer: ReturnType<typeof TileServerRegistry.get>, revision: number) {
    return {
      type: 'UrlTemplate' as const,
      template: tileServer.urlTemplate({ routeId: this.groupId, tileSize: this.tileSize, cacheKey: String(revision) }),
      tileSize: this.tileSize,
      maxZoom: KMLDefaults.DEFAULT_MAX_ZOOM,
      scheme: TileScheme.XYZ,
    };
  }
}

// ─── <mc-kml-feature> ────────────────────────────────────────────────────

interface FeatureParams {
  geometry: KMLFeatureState['geometry'];
  featureId?: string | null;
  properties?: Record<string, unknown>;
  strokeColor?: number | null;
  fillColor?: number | null;
  strokeWidth?: number | null;
  pointRadius?: number | null;
  visible?: boolean;
}

const featureStates = new WeakMap<Element, KMLFeatureState>();

/** `<mc-kml-feature>`: vue-kml's `KMLFeature`. A new `params` is a prop change. */
export class KMLFeatureElement extends HTMLElement {
  static observedAttributes = ['params'];
  private collector: OverlayCollector<KMLFeatureState> | null = null;

  get state(): KMLFeatureState {
    return lazyState(featureStates, this, () => {
      const p = decodeParams<FeatureParams>(this.getAttribute('params'));
      return new KMLFeatureState({ ...p, featureId: p.featureId ?? (this.id || null) });
    });
  }
  set state(next: KMLFeatureState) {
    this.leave();
    featureStates.set(this, next);
    if (this.isConnected) this.join();
  }

  connectedCallback(): void { afterMoves(this, () => this.join()); }
  disconnectedCallback(): void { deferDisconnect(this, () => this.leave()); }

  attributeChangedCallback(_n: string, old: string | null, value: string | null): void {
    if (old === value || !featureStates.has(this)) return;
    const p = decodeParams<FeatureParams>(value);
    const s = this.state;
    s.geometry = p.geometry;
    s.properties = p.properties ?? {};
    s.strokeColor = p.strokeColor ?? null;
    s.fillColor = p.fillColor ?? null;
    s.strokeWidth = p.strokeWidth ?? null;
    s.pointRadius = p.pointRadius ?? null;
    s.visible = p.visible ?? true;
  }

  private join(): void {
    const layer = layerOf(this);
    const collector = layer ? featureCollectorFor(layer) : null;
    if (collector === this.collector) return;
    this.leave();
    this.collector = collector;
    collector?.add(this.state);
  }

  private leave(): void {
    if (this.collector && featureStates.has(this)) this.collector.remove(this.state.id);
    this.collector = null;
  }
}

/** `<mc-kml-features>`: vue-kml's `KMLFeatures` — `.states = [...]` replaces them all. */
export class KMLFeaturesElement extends HTMLElement {
  private collector: OverlayCollector<KMLFeatureState> | null = null;
  private pending: KMLFeatureState[] = [];

  get states(): KMLFeatureState[] { return this.pending; }
  set states(next: KMLFeatureState[]) {
    this.pending = next;
    this.collector?.replaceAll([...next]);
  }

  connectedCallback(): void {
    afterMoves(this, () => {
      const layer = layerOf(this);
      this.collector = layer ? featureCollectorFor(layer) : null;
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
