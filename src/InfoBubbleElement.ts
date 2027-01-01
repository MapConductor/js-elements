import {
  createDefaultIcon,
  createGeoPoint,
  type MarkerIcon,
  type MarkerState,
  type Offset,
  type GeoPointInterface,
  ensureInfoBubbleStyles,
  infoBubblePropsRule,
} from '@mapconductor/js-sdk-core';
import { decodeParams } from './codec';
import { afterMoves, deferDisconnect, hostOf, scopeFor, type MapViewScope } from './scope';

interface BubbleParams {
  /** Id of a `<Marker>` (its element id = its state id). */
  marker?: string;
  position?: GeoPointInterface;
  tailOffset?: Offset;
  bubbleColor?: string;
  borderColor?: string;
  borderWidth?: number;
  contentPadding?: number;
  cornerRadius?: number;
  tailSize?: number;
}

/** Resolves a marker id to the state its element registers. Set by the client entry. */
let resolveMarker: (id: string) => MarkerState | null = () => null;
export function setMarkerResolver(fn: (id: string) => MarkerState | null): void {
  resolveMarker = fn;
}

let sequence = 0;

/**
 * `<mc-info-bubble>`: InfoBubbleCompose.kt's `InfoBubble(marker)` /
 * `InfoBubble(position)` (and `InfoBubbleCustom` with `tailOffset`).
 *
 * The content is the HTML the server rendered inside it. The map view moves
 * this element itself (absolute, inside the map), so nothing is re-rendered
 * or teleported -- the Vue port needed a Teleport for the same thing.
 */
export class InfoBubbleElement extends HTMLElement {
  static observedAttributes = ['params'];
  private scope: MapViewScope | null = null;
  private cleanup: (() => void) | null = null;
  private readonly generatedId = `mc-info-bubble-${++sequence}`;
  /** Set from a script: a state, or null to hide it (over the props); undefined = follow the props. */
  private markerState: MarkerState | null | undefined = undefined;

  /** Anchors the bubble to a MarkerState a script owns (`InfoBubble(marker = state)`). */
  get marker(): MarkerState | null { return this.markerState ?? null; }
  set marker(state: MarkerState | null) {
    this.markerState = state;
    if (state) this.positionValue = undefined;
    if (this.scope) this.reattach();
  }

  /** Anchors the bubble at a point instead (`InfoBubble(position)`); null hides it. */
  private positionValue: GeoPointInterface | null | undefined = undefined;
  get position(): GeoPointInterface | null {
    return this.positionValue ?? decodeParams<BubbleParams>(this.getAttribute('params')).position ?? null;
  }
  set position(point: GeoPointInterface | null) {
    this.positionValue = point;
    this.markerState = undefined;
    if (this.scope) this.reattach();
  }

  connectedCallback(): void { afterMoves(this, () => this.connect()); }
  disconnectedCallback(): void { deferDisconnect(this, () => this.detach()); }

  attributeChangedCallback(_name: string, old: string | null, value: string | null): void {
    if (old !== value && this.scope) this.reattach();
  }

  private connect(): void {
    const host = hostOf(this);
    const scope = host ? scopeFor(host) : null;
    if (scope === this.scope && this.cleanup) return;
    this.detach();
    this.scope = scope;
    if (scope) this.attach(scope);
  }

  private reattach(): void {
    const scope = this.scope;
    this.detach();
    this.scope = scope;
    if (scope) this.attach(scope);
  }

  private attach(scope: MapViewScope): void {
    const params = decodeParams<BubbleParams>(this.getAttribute('params'));
    ensureInfoBubbleStyles();
    infoBubblePropsRule(params)?.install();
    this.style.display = 'block';
    this.style.position = 'absolute';
    this.style.left = '0';
    this.style.top = '0';
    this.style.visibility = 'hidden';
    this.style.pointerEvents = 'auto';
    const tailOffset = params.tailOffset ?? { x: 0.5, y: 1.0 };

    // Set from a script, these win over the props: a marker state, else a position.
    if (this.positionValue !== undefined) {
      params.marker = undefined;
      params.position = this.positionValue ?? undefined;
    }
    // `bubble.marker = null` from a script hides it even when the props name a marker.
    if (this.markerState === null && this.positionValue === undefined) return;
    const marker = this.markerState ?? (params.marker ? resolveMarker(params.marker) : null);
    if (params.marker && !marker) {
      console.warn(`MapConductor: <InfoBubble marker="${params.marker}">: no <Marker id="${params.marker}">`);
      return;
    }
    if (marker) {
      this.cleanup = followMarker(scope, marker, this, tailOffset);
      return;
    }
    if (!params.position) return;
    const position = createGeoPoint(params.position);
    scope.bubbleCollector.add({
      id: this.generatedId,
      markerId: null,
      positionProvider: () => position,
      icon: null,
      tailOffset,
      content: this,
    });
    this.cleanup = () => scope.bubbleCollector.remove(this.generatedId);
  }

  private detach(): void {
    this.cleanup?.();
    this.cleanup = null;
    this.scope = null;
    // Not on a map any more: nothing positions it, so it must not stay where it was.
    this.style.visibility = 'hidden';
  }
}

/**
 * js-sdk-vue's followMarker: re-added only when the icon changes, not on every
 * position change (every frame of an animation or a drag).
 */
function followMarker(scope: MapViewScope, marker: MarkerState, element: HTMLElement, tailOffset: Offset): () => void {
  let icon: MarkerIcon | null = marker.icon;
  // A marker with no icon is drawn with the default pin; offset by that pin's size.
  const add = () => scope.bubbleCollector.add({
    id: marker.id,
    markerId: marker.id,
    positionProvider: () => marker.position,
    zIndexProvider: () => marker.zIndex,
    icon: icon ?? createDefaultIcon(),
    tailOffset,
    content: element,
  });
  add();
  const unsubscribe = marker.asObservable().subscribe(() => {
    if (marker.icon === icon) return;
    icon = marker.icon;
    add();
  });
  return () => {
    unsubscribe();
    scope.bubbleCollector.remove(marker.id);
  };
}
