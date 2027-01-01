import type { MapDesignTypeInterface, MapViewStateInterface } from '@mapconductor/js-sdk-core';
import { decodeParams } from './codec';
import { afterMoves, deferDisconnect, hostOf, scopeFor, type MapViewScope } from './scope';
import type { MapViewElement } from './MapViewElement';

/**
 * Base of an extension's element (`<mc-geojson-layer>`, `<mc-heatmap>`, ...):
 * an element that puts something on the map it is written in (or names with
 * `map="id"`) while it is in the document.
 *
 * Takes care of what every overlay element in this SDK has to get right:
 * finding the map through the server-written attribute, waiting for
 * ClientRouter's DOM moves (afterMoves / deferDisconnect), and attaching to
 * a new map when moved to one. A subclass implements {@link attach} /
 * {@link detach}; `params` is the JSON its component wrote.
 */
export abstract class MapLayerElement<P = Record<string, unknown>> extends HTMLElement {
  private attachedScope: MapViewScope | null = null;
  private attachedHost: MapViewElement | null = null;
  private decoded: P | null = null;

  /** The component's props (the `params` attribute), decoded once. */
  protected get params(): P {
    if (!this.decoded) this.decoded = decodeParams<P>(this.getAttribute('params'));
    return this.decoded;
  }

  /** The map this element is on, while attached. */
  protected get mapElement(): MapViewElement | null { return this.attachedHost; }
  protected get mapState(): MapViewStateInterface<MapDesignTypeInterface<unknown>> | null {
    return this.attachedHost?.state ?? null;
  }
  protected get scope(): MapViewScope | null { return this.attachedScope; }

  /** Puts this element's content on the map. */
  protected abstract attach(scope: MapViewScope, map: MapViewElement): void;
  /** Takes it off again. */
  protected abstract detach(scope: MapViewScope, map: MapViewElement): void;

  connectedCallback(): void {
    afterMoves(this, () => this.connectToHost());
  }

  disconnectedCallback(): void {
    deferDisconnect(this, () => this.disconnectFromHost());
  }

  /** Detaches and attaches again (after a change the subclass cannot apply in place). */
  protected reattach(): void {
    if (!this.attachedScope || !this.attachedHost) return;
    const scope = this.attachedScope;
    const host = this.attachedHost;
    this.detach(scope, host);
    this.attach(scope, host);
  }

  private connectToHost(): void {
    const host = hostOf(this) as MapViewElement | null;
    if (host === this.attachedHost && this.attachedScope) return; // moved within the same map
    this.disconnectFromHost();
    if (!host) return;
    this.attachedHost = host;
    this.attachedScope = scopeFor(host);
    this.attach(this.attachedScope, host);
  }

  private disconnectFromHost(): void {
    if (this.attachedScope && this.attachedHost) this.detach(this.attachedScope, this.attachedHost);
    this.attachedScope = null;
    this.attachedHost = null;
  }
}

/**
 * Runs `wire` with the map's controller: now if the map has one, and again each
 * time the map is (re)created (`mc-map-ready`). What `wire` returns is undone
 * before the next run and by the returned function. For extensions that talk to
 * the controller (vue's `mapContextInternal(context).controller`).
 */
export function withMapController<C = import('@mapconductor/js-sdk-core').MapViewControllerInterface>(
  map: MapViewElement,
  wire: (controller: C) => () => void,
): () => void {
  let undo: (() => void) | null = null;
  const run = () => {
    undo?.();
    undo = null;
    const controller = map.mapController as C | null;
    if (controller) undo = wire(controller);
  };
  run();
  map.addEventListener('mc-map-ready', run);
  return () => {
    map.removeEventListener('mc-map-ready', run);
    undo?.();
    undo = null;
  };
}
