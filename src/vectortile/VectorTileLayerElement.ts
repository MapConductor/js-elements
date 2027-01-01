import {
  RasterTilePreferenceKey,
  TileScheme,
  TileServerRegistry,
  VectorStyleSupportKey,
  createRasterLayerState,
  type AttributionRule,
  type GeoPoint,
  type RasterLayerState,
  type VectorStyleSupport,
} from '@mapconductor/js-sdk-core';
import {
  HANDOVER_MS,
  PMTILES_RELEASE_MS,
  PMTilesSources,
  VectorTileProvider,
  devicePixelRatioClamped,
  geoPackageFeatureAt,
  serveGeoPackages,
  servePMTiles,
  styleAttributions,
  styleText,
  type VectorTileFeature,
} from '@mapconductor/js-vectortile';
import { NO_STYLE_RULES, type StyleRules } from '@mapconductor/js-vectorstyle';
import { MapLayerElement, withMapController, type MapViewElement, type MapViewScope } from '@mapconductor/js-elements';

/** What `<VectorTileLayer>` writes: react-vectortile / vue-vectortile's props, as initial values. */
export interface VectorTileLayerParams {
  /** A `style.json` URL, its raw text, or the parsed object (`pmtiles://` sources are read here). */
  style?: string | object;
  /** Adjustments applied before anything is drawn (js-vectorstyle's `StyleRules`, i.e. `{ json }`). */
  rules?: StyleRules;
  tileSize?: number;
  opacity?: number;
  visible?: boolean;
  /**
   * Where the ground sits among the map's raster layers (higher is above); the
   * labels are 1000 above it. As react-vectortile's / android-vectortile's
   * `zIndex`; not used when the map draws the style itself (`asBasemap`).
   */
  zIndex?: number;
  maxZoom?: number;
  headers?: Record<string, string>;
  asBasemap?: boolean;
}

const clamp = (value: number): number => Math.min(1, Math.max(0, value));
/** How far above the ground the labels are drawn (react-vectortile's LABEL_Z_OFFSET). */
const LABEL_Z_OFFSET = 1000;

/**
 * `<mc-vector-tile-layer>`: vue-vectortile's / react-vectortile's
 * `VectorTileLayer`. A MapLibre vector style drawn on any map: rasterised in
 * the browser (js-vectortile) and served through the local tile server as two
 * raster layers (ground, and labels above it), or -- with `asBasemap` on a map
 * that registers `VectorStyleSupportKey` -- handed to the map directly.
 *
 * The Vue component's watches are the setters here, in the same order and with
 * the same keys: `styleDocument` (the `style` prop) / `rules` restyle in place (no network traffic, a new
 * tile URL so drawn tiles are not reused), `opacity` / `visible` are pushed onto
 * the layer states, `tileSize` / `maxZoom` / `asBasemap` / `headers` rebuild.
 * `onDiagnostics` is told what may keep the style from rendering as intended.
 */
export class VectorTileLayerElement extends MapLayerElement<VectorTileLayerParams> {
  /** Reasons the style may not render as intended (vue-vectortile's `onDiagnostics`). */
  onDiagnostics: ((messages: string[]) => void) | null = null;

  /**
   * The feature of a `geopackage://` source a map click hits, and where
   * (react-vectortile's / android-vectortile's `onClick`). Read after the map's
   * own onMapClick, which still runs: the layer does not take the click.
   */
  get onClick(): ((feature: VectorTileFeature, position: GeoPoint) => void) | null { return this.clickHandler; }
  set onClick(next: ((feature: VectorTileFeature, position: GeoPoint) => void) | null) {
    this.clickHandler = next;
    this.listenToClicks();
  }
  /** Tells the DSL interpreter that this element reads map clicks itself (asynchronously). */
  readonly handlesMapClicks = true;
  private clickHandler: ((feature: VectorTileFeature, position: GeoPoint) => void) | null = null;
  private undoClicks: (() => void) | null = null;
  private clickGeneration = 0;

  private overrides: Partial<VectorTileLayerParams> = {};
  private readonly routeId = `vectortile-${Math.random().toString(36).slice(2, 10)}`;
  private readonly groundRoute = `${this.routeId}-ground`;
  private readonly labelRoute = `${this.routeId}-labels`;

  /** Bumped on every (re)build; async work from an older one is dropped. */
  private generation = 0;
  private provider: VectorTileProvider | null = null;
  /** idle: nothing drawn; booting: the provider is being made; ready: raster layers; direct: handed to the map. */
  private phase: 'idle' | 'booting' | 'ready' | 'direct' = 'idle';
  private credits: AttributionRule[] = [];
  private styleVersion = 0;
  private glyphGeneration = 0;
  private labelDepth = 0;
  private appliedKey: string | null = null;
  private grounds: RasterLayerState[] = [];
  private labels: RasterLayerState[] = [];
  private timers = new Set<ReturnType<typeof setTimeout>>();
  /** The direct path's undo (clearStyle + PMTiles release), while it is in use. */
  private directCleanup: (() => void) | null = null;
  /** The routes serving the `geopackage://` sources of the style drawn now (raster path). */
  private geoPackageReleases: (() => void)[] = [];

  // ---- props (Vue's props; a setter is the prop changing) ----

  private value<K extends keyof VectorTileLayerParams>(key: K): VectorTileLayerParams[K] {
    return key in this.overrides ? this.overrides[key] : this.params[key];
  }

  /**
   * The `style` prop (`style` itself is HTMLElement's): a `style.json` URL,
   * its text, or the parsed object.
   */
  get styleDocument(): string | object | undefined { return this.value('style'); }
  set styleDocument(next: string | object | undefined) {
    this.overrides.style = next;
    this.restyle();
  }
  get rules(): StyleRules | undefined { return this.value('rules'); }
  set rules(next: StyleRules | undefined) {
    this.overrides.rules = next;
    this.restyle();
  }
  get opacity(): number { return this.value('opacity') ?? 1; }
  set opacity(next: number) {
    this.overrides.opacity = next;
    this.pushAppearance();
  }
  get visible(): boolean { return this.value('visible') ?? true; }
  set visible(next: boolean) {
    this.overrides.visible = next;
    this.pushAppearance();
  }
  get zIndex(): number { return this.value('zIndex') ?? 0; }
  set zIndex(next: number) {
    this.overrides.zIndex = next;
    this.pushAppearance();
  }
  get asBasemap(): boolean { return this.value('asBasemap') ?? false; }
  set asBasemap(next: boolean) {
    if (next === this.asBasemap) return;
    this.overrides.asBasemap = next;
    this.rebuild();
  }
  get tileSize(): number | undefined { return this.value('tileSize'); }
  set tileSize(next: number | undefined) {
    this.overrides.tileSize = next;
    this.rebuild();
  }
  get maxZoom(): number { return this.value('maxZoom') ?? 22; }
  set maxZoom(next: number) {
    this.overrides.maxZoom = next;
    this.rebuild();
  }
  get headers(): Record<string, string> | undefined { return this.value('headers'); }
  set headers(next: Record<string, string> | undefined) {
    this.overrides.headers = next;
    this.rebuild();
  }

  /** True while the layer is drawn by the map itself (asBasemap on a vector-style map). */
  get isDirect(): boolean { return this.phase === 'direct'; }
  /** The raster layers on the map now: ground first, then labels. */
  get rasterStates(): readonly RasterLayerState[] { return [...this.grounds, ...this.labels]; }

  // ---- MapLayerElement ----

  protected attach(_scope: MapViewScope, _map: MapViewElement): void {
    this.rebuild();
    this.listenToClicks();
  }

  protected detach(scope: MapViewScope, _map: MapViewElement): void {
    this.undoClicks?.();
    this.undoClicks = null;
    this.teardown(scope);
  }

  /** Map clicks reach `onClick` while it is set and the layer is on a map. */
  private listenToClicks(): void {
    this.undoClicks?.();
    this.undoClicks = null;
    const map = this.mapElement;
    if (!this.clickHandler || !map) return;
    this.undoClicks = withMapController(map, (controller) =>
      controller.addMapClickObserver?.((point) => this.featureClick(point)) ?? (() => {}),
    );
  }

  private featureClick(point: GeoPoint): void {
    const style = this.styleDocument;
    const zoom = this.mapState?.cameraPosition.zoom;
    if (style === undefined || zoom === undefined) return;
    // Only the latest click is answered.
    const generation = ++this.clickGeneration;
    void geoPackageFeatureAt(style, this.headers, point.longitude, point.latitude, zoom)
      .then((feature) => {
        if (feature && generation === this.clickGeneration) this.clickHandler?.(feature, point);
      })
      .catch((error: unknown) => this.report([`the clicked feature could not be read: ${String(error)}`]));
  }

  // ---- what the Vue watches do ----

  private report(messages: string[]): void {
    this.onDiagnostics?.(messages);
  }

  private get styleKey(): string {
    const style = this.styleDocument;
    return typeof style === 'string' ? style : JSON.stringify(style ?? null);
  }
  private get rulesJson(): string { return this.rules?.json ?? NO_STYLE_RULES.json; }
  /** What identifies the document actually drawn. */
  private get drawnKey(): string { return `${this.styleKey}\u0000${this.rulesJson}`; }

  /** The document as it will be drawn: the author's style with `rules` applied. */
  private async drawnStyle(): Promise<string | object> {
    const document = this.styleDocument;
    if (document === undefined) throw new Error('VectorTileLayer: no style');
    const json = this.rulesJson;
    if (json === NO_STYLE_RULES.json) return document;
    const { compileStyle } = await import('@mapconductor/js-vectorstyle');
    const compiled = await compileStyle(await styleText(document), json);
    if (compiled.diagnostics.length > 0) this.report([...compiled.diagnostics]);
    return compiled.style as object;
  }

  /**
   * The style with its `geopackage://` sources served from the local tile
   * server. A style given by URL (a ```mapconductor block's `style` file) is
   * read first: serveGeoPackages looks for the sources in the document itself.
   * A style that names no GeoPackage is handed on as it came.
   */
  private async servingGeoPackages(
    document: string | object,
    tileServer: ReturnType<typeof TileServerRegistry.get>,
    releases: (() => void)[],
  ): Promise<string | object> {
    let style = document;
    if (typeof style === 'string' && !/^\s*\{/.test(style)) {
      const text = await styleText(style);
      if (!text.includes('geopackage:')) return document;
      style = JSON.parse(text) as object;
    }
    return serveGeoPackages(style, this.headers, tileServer, releases, (m) => this.report(m));
  }

  private get preference() {
    return this.mapState?.serviceRegistry.get(RasterTilePreferenceKey) ?? undefined;
  }
  /** CSS px one tile covers on screen; what the style is read at. */
  private get cssTileSize(): number { return this.tileSize ?? this.preference?.preferredTileSize ?? 512; }
  /** Pixels drawn per tile. */
  private get pixelTileSize(): number { return Math.round(this.cssTileSize * devicePixelRatioClamped()); }
  /** What the map is told: device px or CSS px, as the provider says. */
  private get declaredTileSize(): number {
    return this.preference?.layoutInDevicePixels ? this.pixelTileSize : this.cssTileSize;
  }

  /** Tears down and starts again (the Vue component's build watch). */
  private rebuild(): void {
    const scope = this.scope;
    if (!scope) return;
    this.teardown(scope);
    if (this.styleDocument === undefined) return;
    const generation = ++this.generation;
    const direct = this.asBasemap ? this.mapState?.serviceRegistry.get(VectorStyleSupportKey) ?? undefined : undefined;
    if (direct) {
      this.phase = 'direct';
      this.showDirect(direct, generation);
      return;
    }
    this.phase = 'booting';
    this.boot(scope, generation);
  }

  private teardown(scope: MapViewScope): void {
    this.generation++;
    this.phase = 'idle';
    this.appliedKey = null;
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    for (const state of [...this.grounds, ...this.labels]) scope.rasterLayerCollector.remove(state.id);
    this.grounds = [];
    this.labels = [];
    const tileServer = TileServerRegistry.get();
    tileServer.unregister(this.groundRoute);
    tileServer.unregister(this.labelRoute);
    this.provider?.dispose();
    this.provider = null;
    this.geoPackageReleases.splice(0).forEach((done) => done());
    this.directCleanup?.();
    this.directCleanup = null;
  }

  /** The raster path: a provider rendering both halves, served by the tile server. */
  private boot(scope: MapViewScope, generation: number): void {
    const tileServer = TileServerRegistry.get();
    const bootKey = this.drawnKey;
    void (async () => {
      // The service worker has to control the page before any tile request is made.
      tileServer.startServiceWorker('/tile-sw.js');
      await tileServer.waitForController();
      if (generation !== this.generation) return;
      // `geopackage://` sources: the file's feature tables, cut into tiles on the local tile server.
      const releases: (() => void)[] = [];
      const style = await this.servingGeoPackages(await this.drawnStyle(), tileServer, releases);
      if (generation !== this.generation) {
        releases.forEach((done) => done());
        return;
      }
      this.geoPackageReleases = releases;
      const created = await VectorTileProvider.create({
        style,
        tileSize: this.pixelTileSize,
        displayTileSize: this.cssTileSize,
        cacheBytes: 48 * 1024 * 1024,
        persistSourceTiles: true,
        persistRenderedTiles: true,
        headers: this.headers,
        onWarning: (message: string) => {
          if (generation === this.generation) this.report([message]);
        },
      });
      if (generation !== this.generation) {
        created.dispose();
        return;
      }
      this.provider = created;
      created.onGlyphsLoaded = (glyphs: number) => {
        if (generation !== this.generation) return;
        this.glyphGeneration = glyphs;
        this.pushLabels();
      };
      tileServer.register(this.groundRoute, created.groundTiles);
      tileServer.register(this.labelRoute, created.labelTiles);
      if (created.diagnostics.length > 0) this.report(created.diagnostics);
      this.credits = created.attributions.map((attribution: string) => ({ attribution }));
      this.phase = 'ready';
      this.appliedKey = bootKey;
      if (this.scope !== scope) return;
      this.pushGround();
      this.pushLabels();
      // Changed while booting: apply it now.
      if (this.drawnKey !== bootKey) this.restyle();
    })().catch((error: unknown) => {
      if (generation !== this.generation) return;
      this.phase = 'idle';
      this.report([`style could not be loaded: ${String(error)}`]);
    });
  }

  /** The direct path: handed over rather than rasterised. */
  private showDirect(direct: VectorStyleSupport, generation: number): void {
    const releases: (() => void)[] = [];
    const release = () => releases.splice(0).forEach((done) => done());
    const tileServer = TileServerRegistry.get();
    this.appliedKey = this.drawnKey;
    void this.drawnStyle()
      .then(async (document) => {
        // `pmtiles://` and `geopackage://` sources are read here and served from the local tile server.
        const withGeoPackages = await this.servingGeoPackages(document, tileServer, releases);
        const shown = PMTilesSources.mayName(withGeoPackages)
          ? await servePMTiles(withGeoPackages, this.headers, tileServer, releases)
          : withGeoPackages;
        if (generation !== this.generation) {
          release();
          return;
        }
        direct.showStyle(shown, styleAttributions(document));
        this.report(['direct: the map draws the style itself']);
      })
      .catch((error: unknown) => {
        if (generation === this.generation) this.report([`style could not be applied: ${String(error)}`]);
      });
    this.directCleanup = () => {
      direct.clearStyle();
      // After the clear's grace period, so a remount handing the same style
      // straight back never finds its tiles gone.
      setTimeout(release, PMTILES_RELEASE_MS);
    };
  }

  /** `style` / `rules` changed: a re-rasterise in place, or a new hand-over. */
  private restyle(): void {
    if (!this.scope) return;
    switch (this.phase) {
      case 'idle':
        this.rebuild();
        return;
      case 'booting':
        // Picked up when the provider is ready (boot compares the key).
        return;
      case 'direct':
        if (this.appliedKey !== this.drawnKey) this.rebuild();
        return;
      case 'ready':
        break;
    }
    if (this.styleDocument === undefined) {
      this.rebuild();
      return;
    }
    const current = this.provider;
    const key = this.drawnKey;
    if (!current || this.appliedKey === key) return;
    this.appliedKey = key;
    const generation = this.generation;
    const releases: (() => void)[] = [];
    const tileServer = TileServerRegistry.get();
    this.drawnStyle()
      .then((document) => this.servingGeoPackages(document, tileServer, releases))
      .then((document) => current.setStyle(document))
      .then((diagnostics: string[]) => {
        // The routes the previous style read from go once the tiles drawn from them are replaced.
        const previous = this.geoPackageReleases;
        this.geoPackageReleases = releases;
        setTimeout(() => previous.forEach((done) => done()), HANDOVER_MS);
        // A later restyle supersedes this one; a rebuild drops it.
        if (generation !== this.generation || this.appliedKey !== key) return;
        if (diagnostics.length > 0) this.report(diagnostics);
        this.credits = current.attributions.map((attribution: string) => ({ attribution }));
        this.styleVersion += 1;
        this.pushGround();
        this.pushLabels();
      })
      .catch((error: unknown) => {
        if (generation === this.generation) this.report([`style could not be applied: ${String(error)}`]);
      });
  }

  private source(route: string, cacheKey: string) {
    const tileServer = TileServerRegistry.get();
    const declared = this.declaredTileSize;
    return {
      type: 'UrlTemplate' as const,
      template: tileServer.urlTemplate({ routeId: route, tileSize: declared, cacheKey }),
      tileSize: declared,
      maxZoom: this.maxZoom,
      attributionRules: this.credits,
      scheme: TileScheme.XYZ,
    };
  }

  /** The ground: geometry only, keyed by the style alone. */
  private pushGround(): void {
    const scope = this.scope;
    if (!scope || this.phase !== 'ready') return;
    const version = this.styleVersion;
    const id = `${this.groundRoute}-s${version}`;
    if (this.grounds.some((state) => state.id === id)) return;
    const next = createRasterLayerState({
      id,
      source: this.source(this.groundRoute, `s${version}`),
      opacity: clamp(this.opacity),
      visible: this.visible,
      zIndex: this.zIndex,
    });
    this.grounds = [...this.grounds, next];
    scope.rasterLayerCollector.add(next);
    this.later(() => {
      const gone = this.grounds.slice(0, -1);
      this.grounds = this.grounds.slice(-1);
      for (const state of gone) scope.rasterLayerCollector.remove(state.id);
    });
  }

  /**
   * The labels: replaced on a restyle and on every glyph arrival, always above
   * the ground and above the generation they take over from.
   */
  private pushLabels(): void {
    const scope = this.scope;
    if (!scope || this.phase !== 'ready') return;
    const key = `s${this.styleVersion}-g${this.glyphGeneration}`;
    const id = `${this.labelRoute}-${key}`;
    if (this.labels.some((state) => state.id === id)) return;
    this.labelDepth += 1;
    const next = createRasterLayerState({
      id,
      source: this.source(this.labelRoute, key),
      opacity: clamp(this.opacity),
      visible: this.visible,
      zIndex: this.zIndex + LABEL_Z_OFFSET + this.labelDepth,
    });
    this.labels = [...this.labels, next];
    scope.rasterLayerCollector.add(next);
    this.later(() => {
      const gone = this.labels.slice(0, -1);
      this.labels = this.labels.slice(-1);
      for (const state of gone) scope.rasterLayerCollector.remove(state.id);
    });
  }

  private later(run: () => void): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      run();
    }, HANDOVER_MS);
    this.timers.add(timer);
  }

  /** Opacity and visibility do not change what a tile contains: pushed onto the states. */
  private pushAppearance(): void {
    const opacity = clamp(this.opacity);
    const shown = this.visible;
    for (const state of [...this.grounds, ...this.labels]) {
      state.opacity = opacity;
      state.visible = shown;
    }
    for (const state of this.grounds) state.zIndex = this.zIndex;
    this.labels.forEach((state, i) => { state.zIndex = this.zIndex + LABEL_Z_OFFSET + this.labelDepth - (this.labels.length - 1 - i); });
  }
}
