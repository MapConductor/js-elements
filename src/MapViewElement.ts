import {
  MapViewStyleHost,
  ScreenProjectionRequirement,
  bounceInterpolation,
  createCollectorMarkerRenderingSupport,
  mapViewStateInternal,
  markerIconExtentPx,
  resolveCameraRestriction,
  MarkerAnimation,
  MarkerRenderingSupportKey,
  type BaseMapViewController,
  type CameraRestriction,
  type CircleTilingOptions,
  type GeoPoint,
  type GeoRectBounds,
  type MapCameraPosition,
  type MapDesignTypeInterface,
  type MapViewControllerInterface,
  type MapViewStateInterface,
  type MapViewStyle,
  type MarkerAnimationOverlayEntry,
  type Offset,
  type PolylineTilingOptions,
  type TileActivity,
  MapViewBinder,
  infoBubbleOffset,
  resolveMapAttributions,
  sortInfoBubblesForStacking,
  toNativeHeading,
} from '@mapconductor/js-sdk-core';
import { decodeParams } from './codec';
import { MAP_HOST_ATTR, afterMoves, deferDisconnect, lazyState, scopeFor, type InfoBubbleEntry, type MapViewScope } from './scope';

type AnyState = MapViewStateInterface<MapDesignTypeInterface<unknown>>;

/** The controller surface the base view uses: every web provider's controller has it. */
export type MapViewHostController = MapViewControllerInterface & {
  /** Every web provider has it; not on the interface on purpose (see MapViewControllerInterface). */
  getCameraPosition?(): MapCameraPosition | null;
  setMarkerAnimationOverlayHost?(host: ((entry: MarkerAnimationOverlayEntry) => void) | null): void;
};

/**
 * Props every map view takes (`MapViewBaseProps` in js-sdk-react / js-sdk-vue),
 * minus the callbacks and `state`: those are set from a page script.
 */
export interface MapViewParams {
  cameraRestriction?: CameraRestriction | null;
  restrictBounds?: GeoRectBounds | null;
  minZoom?: number;
  maxZoom?: number;
  polylineTilingOptions?: PolylineTilingOptions;
  circleTilingOptions?: CircleTilingOptions;
}

const states = new WeakMap<Element, AnyState>();

/** How long reset() takes the camera back. */
const RESET_CAMERA_MS = 600;

const overlayLayerStyle = 'position:absolute;inset:0;pointer-events:none;overflow:hidden';

/**
 * The provider-independent half of every `<mc-xxx-map-view>`: what the React
 * provider views do in their effects (and the Vue views in onMounted / watch),
 * in the same order. A provider supplies {@link createState},
 * {@link initializeMap} and {@link destroyMap}.
 *
 * Callbacks are properties with the Android / React names
 * (`el.onMapClick = (point) => ...`): params are JSON and cannot carry functions.
 */
export abstract class MapViewElement<
  S extends AnyState = AnyState,
  C extends MapViewHostController = MapViewHostController,
  P extends MapViewParams = MapViewParams,
> extends HTMLElement {
  onMapLoaded: ((state: S) => void) | null = null;
  onMapClick: ((point: GeoPoint) => void) | null = null;
  onMapLongClick: ((point: GeoPoint) => void) | null = null;
  onCameraMoveStart: ((camera: MapCameraPosition) => void) | null = null;
  onCameraMove: ((camera: MapCameraPosition) => void) | null = null;
  onCameraMoveEnd: ((camera: MapCameraPosition) => void) | null = null;
  onStyleDiagnostics: ((diagnostics: readonly string[]) => void) | null = null;
  onError: ((error: Error) => void) | null = null;

  /** The props from the server, then whatever a script assigns through the setters. */
  protected params!: P;
  protected controller: C | null = null;
  private mounted = false;
  private generation = 0;
  private cleanups: (() => void)[] = [];
  private bubbles: InfoBubbleEntry[] = [];
  private bubbleSizes = new WeakMap<Element, { width: number; height: number }>();
  private resizeObserver: ResizeObserver | null = null;
  private layoutQueued = false;
  private animationLayer: HTMLElement | null = null;
  private attributionEl: HTMLElement | null = null;
  private mapStyleValue: MapViewStyle | null = null;
  private styleHost: MapViewStyleHost | null = null;
  private loadedResolve!: (state: S) => void;
  /** Resolves when the map has loaded (onMapLoaded). */
  readonly loaded: Promise<S> = new Promise((resolve) => { this.loadedResolve = resolve; });

  /** Builds the state from the server's params. Called once, on first use. */
  protected abstract createState(params: P): S;
  /** Creates the map in `container`; resolves with its controller. */
  protected abstract initializeMap(container: HTMLElement, state: S, params: P): Promise<C>;
  /** Destroys what {@link initializeMap} created. */
  protected abstract destroyMap(): void;
  /** True for the error a provider throws when it is destroyed before it loaded. */
  protected isDestroyedBeforeLoad(_error: unknown): boolean { return false; }
  /** Services registered before the map exists (e.g. vector style as design). Returns the undo. */
  protected registerEarlyServices(_state: S): () => void { return () => {}; }
  /** Provider-specific wiring once the controller is there. Returns the undo. */
  protected onControllerReady(_controller: C, _state: S): () => void { return () => {}; }

  /**
   * The map's controller once the map exists (null before, and after it is
   * destroyed). For extensions (vue's mapContextInternal(context).controller);
   * pair it with the `mc-map-ready` event, fired each time a map is created.
   */
  get mapController(): C | null { return this.controller; }

  /** The tile drawing of one overlay kind (what `<Circles onAddEnd>` waits for), once the map exists. */
  overlayTileActivity(kind: string): TileActivity | null {
    const ctrl = this.controller as unknown as { overlayTileActivity?(kind: string): TileActivity | null } | null;
    return ctrl?.overlayTileActivity?.(kind) ?? null;
  }

  /** The map's state: the same object the Android / React / Vue views take. */
  get state(): S {
    return lazyState(states, this, () => {
      this.ensureParams();
      const state = this.createState(this.params);
      // What the page says, for reset(): the state as it is made from the server's params.
      this.initialCamera = state.cameraPosition;
      this.initialDesign = state.mapDesignType;
      return state;
    }) as S;
  }

  private initialCamera: MapCameraPosition | null = null;
  private initialDesign: unknown = null;

  /**
   * Back to the map as the page wrote it: the initial camera and design. Then
   * fires `mc-reset` on this element, for what else the page keeps (a
   * ```mapconductor block puts its vars back; a page script can listen too).
   * The `ResetButton` of the DSL calls this.
   */
  reset(): void {
    const state = this.state;
    if (this.initialDesign !== null && state.mapDesignType !== this.initialDesign) {
      (state as { mapDesignType: unknown }).mapDesignType = this.initialDesign;
    }
    this.dispatchEvent(new CustomEvent('mc-reset'));
    const camera = this.initialCamera;
    if (camera && this.controller) void this.controller.animateCamera(camera, RESET_CAMERA_MS);
  }

  // ---- props a script may change (Vue/React props that the views watch) ----

  get mapStyle(): MapViewStyle | null { return this.mapStyleValue; }
  set mapStyle(value: MapViewStyle | null) {
    this.mapStyleValue = value;
    this.applyMapStyle();
  }
  get cameraRestriction(): CameraRestriction | null { this.ensureParams(); return this.params.cameraRestriction ?? null; }
  set cameraRestriction(value: CameraRestriction | null) { this.updateParams({ cameraRestriction: value } as Partial<P>); }
  set restrictBounds(value: GeoRectBounds | null) { this.updateParams({ restrictBounds: value } as Partial<P>); }
  set minZoom(value: number | undefined) { this.updateParams({ minZoom: value } as Partial<P>); }
  set maxZoom(value: number | undefined) { this.updateParams({ maxZoom: value } as Partial<P>); }
  set polylineTilingOptions(value: PolylineTilingOptions | undefined) { this.updateParams({ polylineTilingOptions: value } as Partial<P>); }
  set circleTilingOptions(value: CircleTilingOptions | undefined) { this.updateParams({ circleTilingOptions: value } as Partial<P>); }

  protected updateParams(patch: Partial<P>): void {
    this.ensureParams();
    this.params = { ...this.params, ...patch };
    if (this.controller) this.applyParams(this.controller);
  }

  /** Re-applies the params a script can change. Providers extend it (projection, ...). */
  protected applyParams(controller: C): void {
    const { polylineTilingOptions, circleTilingOptions, cameraRestriction, restrictBounds, minZoom, maxZoom } = this.params;
    if (polylineTilingOptions) controller.setPolylineTilingOptions?.(polylineTilingOptions);
    if (circleTilingOptions) controller.setCircleTilingOptions?.(circleTilingOptions);
    controller.setCameraRestriction?.(
      resolveCameraRestriction({ cameraRestriction, restrictBounds, minZoom, maxZoom }),
    );
  }

  private ensureParams(): void {
    if (!this.params) this.params = decodeParams<P>(this.getAttribute('params'));
  }

  // ---- lifecycle ----

  connectedCallback(): void {
    if (this.mounted) return; // moved, not new
    afterMoves(this, () => {
      if (!this.mounted) this.mount();
    });
  }

  disconnectedCallback(): void {
    deferDisconnect(this, () => this.unmount());
  }

  private mount(): void {
    this.mounted = true;
    const generation = ++this.generation;
    this.setAttribute(MAP_HOST_ATTR, '');
    const state = this.state;
    const scope = scopeFor(this);
    const internal = mapViewStateInternal(state);

    const container = this.querySelector<HTMLElement>(':scope > [data-mc-canvas]') ?? this.createLayer('data-mc-canvas', 'width:100%;height:100%', true);
    this.animationLayer = this.createLayer('data-mc-animations', overlayLayerStyle);

    this.cleanups.push(this.registerEarlyServices(state));
    this.resizeObserver = new ResizeObserver((entries) => {
      for (const e of entries) this.bubbleSizes.set(e.target, { width: e.contentRect.width, height: e.contentRect.height });
      this.queueLayout();
    });
    this.cleanups.push(() => this.resizeObserver?.disconnect());

    // What the map is created with. A script may change either before the map is
    // ready (a page's setup on a first load); those requests must not be lost.
    const cameraAtInit = state.cameraPosition;
    const designAtInit = state.mapDesignType;
    this.initializeMap(container, state, this.params)
      .then((ctrl) => {
        if (generation !== this.generation) return;
        const requestedCamera = state.cameraPosition !== cameraAtInit ? state.cameraPosition : null;
        internal.setController(ctrl);
        // The design setter only stores the value while there is no controller.
        if (state.mapDesignType !== designAtInit) {
          (ctrl as unknown as { setMapDesignType?(design: unknown): void }).setMapDesignType?.(state.mapDesignType);
        }
        internal.setMapDesignTypeChangeListener(() => this.queueLayout());
        internal.setCameraPositionChangeListener(() => this.queueLayout());
        this.controller = ctrl;
        this.cleanups.push(() => {
          internal.setMapDesignTypeChangeListener(null);
          internal.setCameraPositionChangeListener(null);
          internal.setController(null);
        });

        ctrl.setCameraMoveStartListener((camera: MapCameraPosition) => {
          internal.updateCameraPosition(camera);
          this.onCameraMoveStart?.(camera);
        });
        ctrl.setCameraMoveListener((camera: MapCameraPosition) => {
          internal.updateCameraPosition(camera);
          this.onCameraMove?.(camera);
          this.queueLayout();
        });
        ctrl.setCameraMoveEndListener((camera: MapCameraPosition) => {
          internal.updateCameraPosition(camera);
          this.onCameraMoveEnd?.(camera);
          this.queueLayout();
        });
        ctrl.setMapClickListener((point: GeoPoint) => this.onMapClick?.(point));
        ctrl.setMapLongClickListener((point: GeoPoint) => this.onMapLongClick?.(point));
        ctrl.setMapInitializedListener(() => {
          if (requestedCamera) {
            // moveCameraTo before the map existed: go there (its events update the state)
            // instead of writing the map's starting camera over the request.
            void ctrl.moveCamera(requestedCamera);
          } else {
            const initial = ctrl.getCameraPosition?.() ?? null;
            if (initial) internal.updateCameraPosition(initial);
          }
          this.onMapLoaded?.(state);
          this.loadedResolve(state);
          this.queueLayout();
        });

        // The wiring every provider view shares (js-sdk-core MapViewBinder,
        // android-sdk-core's MapViewBinder): overlay rendering, in-place updates,
        // marker animations. A marker dragged moves the bubbles anchored to it,
        // and a raster's source decides the attribution shown.
        const binder = new MapViewBinder(scope);
        binder.bindOverlays(ctrl, {
          onMarkerUpdated: () => this.queueLayout(),
          onRasterLayerUpdated: () => this.queueLayout(),
        });
        this.cleanups.push(() => binder.unbindOverlays());

        // InfoBubble entries. Android's MapViewBase.kt bubbles.forEach block.
        this.cleanups.push(scope.bubbleCollector.subscribe((map) => {
          const next = Array.from(map.values());
          for (const old of this.bubbles) {
            if (!next.includes(old)) this.resizeObserver?.unobserve(old.content);
          }
          for (const entry of next) this.resizeObserver?.observe(entry.content);
          this.bubbles = next;
          this.queueLayout();
        }));

        // Drop / Bounce animations go to the screen-space layer.
        if (ctrl.setMarkerAnimationOverlayHost) {
          this.cleanups.push(scope.markerAnimationStore.subscribe((entries) => this.syncAnimations(entries, ctrl, state)));
        }

        this.cleanups.push(scope.rasterLayerCollector.subscribe(() => this.queueLayout()));


        // useMapUISettings
        if (ctrl.applyUISettings) {
          ctrl.applyUISettings(state.uiSettings);
          internal.setUISettingsChangeListener((settings) => ctrl.applyUISettings?.(settings));
          this.cleanups.push(() => internal.setUISettingsChangeListener(null));
        }
        // useMarkerRenderingSupport
        const support = createCollectorMarkerRenderingSupport({ collector: scope.markerCollector, holder: ctrl.holder });
        state.serviceRegistry.put(MarkerRenderingSupportKey, support);
        this.cleanups.push(() => {
          if (state.serviceRegistry.get(MarkerRenderingSupportKey) === support) {
            state.serviceRegistry.remove(MarkerRenderingSupportKey);
          }
        });

        this.applyParams(ctrl);
        this.applyMapStyle();
        this.cleanups.push(this.onControllerReady(ctrl, state));
        this.dispatchEvent(new CustomEvent('mc-map-ready'));
      })
      .catch((error: unknown) => {
        if (this.isDestroyedBeforeLoad(error)) return;
        console.error('MapConductor: failed to initialize the map:', error);
        this.onError?.(error as Error);
      });
  }

  private unmount(): void {
    if (!this.mounted) return;
    this.mounted = false;
    this.generation++;
    this.styleHost?.dispose();
    this.styleHost = null;
    for (const cleanup of this.cleanups.splice(0).reverse()) cleanup();
    this.controller = null;
    this.destroyMap();
    this.animationLayer?.remove();
    this.attributionEl?.remove();
    this.animationLayer = this.attributionEl = null;
    for (const { img } of this.animationImages.values()) img.remove();
    this.animationImages.clear();
  }

  private createLayer(attr: string, style: string, prepend = false): HTMLElement {
    const div = document.createElement('div');
    div.setAttribute(attr, '');
    div.style.cssText = style;
    if (prepend) this.prepend(div);
    else this.append(div);
    return div;
  }

  // ---- useMapViewStyle ----

  private applyMapStyle(): void {
    const ctrl = this.controller as unknown as BaseMapViewController | null;
    if (!ctrl) return;
    const canHost = typeof ctrl.addStyleLoadedListener === 'function' && typeof ctrl.mountRasterLayer === 'function';
    if (canHost && !this.styleHost) this.styleHost = new MapViewStyleHost(this.state.serviceRegistry, ctrl);
    this.styleHost?.apply(this.mapStyleValue, (diagnostics) => this.onStyleDiagnostics?.(diagnostics));
  }

  // ---- what follows the camera ----

  /**
   * React re-renders the whole view on every camera tick, Vue a small inner
   * component. Here: one microtask, so it is done before this frame paints
   * (a frame later and a bubble trails the map by ~15px while dragging).
   */
  protected queueLayout(): void {
    if (this.layoutQueued) return;
    this.layoutQueued = true;
    queueMicrotask(() => {
      this.layoutQueued = false;
      if (!this.controller) return;
      this.layoutAttribution();
      this.layoutBubbles(this.controller);
    });
  }

  /** MapAttributionOverlay. */
  private layoutAttribution(): void {
    const state = this.state;
    const rasters = scopeFor(this).rasterLayerCollector.values();
    const attributions = resolveMapAttributions(state.mapDesignType.attributionRules ?? [], rasters, state.cameraPosition);
    if (attributions.length === 0) {
      this.attributionEl?.remove();
      this.attributionEl = null;
      return;
    }
    if (!this.attributionEl) {
      const el = document.createElement('div');
      el.className = 'mc-map-attribution';
      el.setAttribute('role', 'note');
      el.style.cssText = 'position:absolute;right:4px;bottom:0;z-index:1000;max-width:calc(100% - 8px);' +
        'padding:2px 5px;background:rgba(255,255,255,0.85);color:#222;font:10px/1.35 sans-serif;' +
        'text-align:right;pointer-events:auto';
      this.append(el);
      this.attributionEl = el;
    }
    const html = attributions.map((a) => `<span>${a}</span>`).join(' | ');
    if (this.attributionEl.innerHTML !== html) this.attributionEl.innerHTML = html;
  }

  /** InfoBubbleOverlay's arithmetic, applied to each `<mc-info-bubble>`. */
  private layoutBubbles(ctrl: C): void {
    if (this.bubbles.length === 0) return;
    if (!ScreenProjectionRequirement.check(this.state.serviceRegistry, 'this provider', 'InfoBubble')) return;
    this.stackBubbles();
    for (const entry of this.bubbles) {
      const p = ctrl.holder.toScreenOffset(entry.positionProvider());
      if (p instanceof Promise) {
        void p.then((offset) => this.placeBubble(entry, offset));
      } else {
        this.placeBubble(entry, p);
      }
    }
  }

  /**
   * The bubbles stacked as their markers (js-sdk-core's sortInfoBubblesForStacking):
   * the bubble of the marker in front is in front. A later sibling is drawn over an
   * earlier one, so the bubbles sharing a parent are put in that order in the DOM,
   * where they already are, and only when the order changed. A move keeps the bubble
   * attached (it re-connects to the same map).
   */
  private stackBubbles(): void {
    if (this.bubbles.length < 2) return;
    const camera = this.state.cameraPosition;
    const ordered = sortInfoBubblesForStacking(this.bubbles, toNativeHeading(camera.bearing ?? 0), camera.position.longitude);
    const byParent = new Map<Element, HTMLElement[]>();
    for (const { content } of ordered) {
      const parent = content.parentElement;
      if (!parent) continue;
      byParent.set(parent, [...(byParent.get(parent) ?? []), content]);
    }
    for (const [parent, wanted] of byParent) {
      if (wanted.length < 2) continue;
      const current = [...parent.children].filter((c) => wanted.includes(c as HTMLElement));
      if (current.every((c, i) => c === wanted[i])) continue;
      const anchor = current[current.length - 1]!.nextSibling;
      const move = (parent as Element & { moveBefore?: (node: Node, child: Node | null) => void }).moveBefore;
      for (const el of wanted) {
        if (move) move.call(parent, el, anchor);
        else parent.insertBefore(el, anchor);
      }
    }
  }

  private placeBubble(entry: InfoBubbleEntry, p: Offset | null): void {
    const el = entry.content;
    if (!p) { el.style.visibility = 'hidden'; return; }
    const icon = entry.icon;
    const iconSize = markerIconExtentPx(icon);
    const iconOffset = icon ? icon.anchor : { x: 0.5, y: 0.5 };
    const infoAnchor = icon ? icon.infoAnchor : { x: 0.5, y: 0.5 };
    const { width, height } = this.bubbleSizes.get(el) ?? { width: 0, height: 0 };
    const { x, y } = infoBubbleOffset({
      position: p,
      iconSize,
      iconAnchor: iconOffset,
      infoAnchor,
      tailOffset: entry.tailOffset,
      bubbleSize: { width, height },
    });
    // A bubble written outside the map (`<InfoBubble map="id">`, on a map persisted
    // across pages) stays where the page put it; it is offset by where the map is
    // relative to the box it is positioned in, instead of being moved into the map.
    let dx = 0;
    let dy = 0;
    if (!this.contains(el)) {
      const parent = (el.offsetParent as HTMLElement | null) ?? document.documentElement;
      const mapBox = this.getBoundingClientRect();
      const parentBox = parent.getBoundingClientRect();
      dx = mapBox.left - parentBox.left - parent.clientLeft + parent.scrollLeft;
      dy = mapBox.top - parentBox.top - parent.clientTop + parent.scrollTop;
    }
    el.style.left = `${x + dx}px`;
    el.style.top = `${y + dy}px`;
    // Not shown until measured: before that its top-left would sit on the marker for a frame.
    el.style.visibility = width > 0 || height > 0 ? 'visible' : 'hidden';
  }

  /**
   * MarkerAnimationLayer: one <img> per running Drop / Bounce, driven by rAF.
   * One run per entry: a new animation of a marker is a new entry (js-sdk-core's
   * store finishes the old one first), and gets a new <img>.
   */
  private animationImages = new Map<string, { entry: MarkerAnimationOverlayEntry; img: HTMLImageElement }>();

  private syncAnimations(entries: MarkerAnimationOverlayEntry[], ctrl: C, state: S): void {
    const layer = this.animationLayer;
    if (!layer) return;
    const running = new Map(entries.map((e) => [e.id, e]));
    for (const [id, shown] of this.animationImages) {
      if (running.get(id) !== shown.entry) { shown.img.remove(); this.animationImages.delete(id); }
    }
    if (entries.length > 0 && !ScreenProjectionRequirement.check(state.serviceRegistry, 'this provider', 'marker animation overlay')) return;
    for (const entry of entries) {
      if (this.animationImages.has(entry.id)) continue;
      const img = document.createElement('img');
      img.src = entry.bitmapIcon.url;
      img.width = entry.bitmapIcon.size.width;
      img.height = entry.bitmapIcon.size.height;
      img.draggable = false;
      img.alt = '';
      img.style.cssText = 'position:absolute;left:0;top:0;opacity:0;will-change:transform';
      layer.append(img);
      this.animationImages.set(entry.id, { entry, img });
      this.runAnimation(entry, img, ctrl);
    }
  }

  private runAnimation(entry: MarkerAnimationOverlayEntry, img: HTMLImageElement, ctrl: C): void {
    const startTime = performance.now();
    const duration = Math.max(1, entry.durationMillis);
    const interpolate = entry.animation === MarkerAnimation.Bounce ? bounceInterpolation : (t: number) => t;
    const { anchor, size } = entry.bitmapIcon;
    const tick = async () => {
      if (!img.isConnected) return;
      const elapsed = performance.now() - startTime;
      const progress = Math.min(1, elapsed / duration);
      const t = Math.min(1, Math.max(0, interpolate(progress)));
      const target = await Promise.resolve(ctrl.holder.toScreenOffset(entry.state.position));
      if (!img.isConnected) return;
      if (target == null) {
        img.style.opacity = '0';
      } else {
        const endX = target.x - anchor.x * size.width;
        const endY = target.y - anchor.y * size.height;
        const startY = -size.height;
        img.style.opacity = '1';
        img.style.transform = `translate(${endX}px, ${startY + (endY - startY) * t}px)`;
      }
      if (progress < 1) requestAnimationFrame(() => void tick());
      else entry.onFinished();
    };
    void tick();
  }
}

export type { MapViewScope };
