import {
  MapViewScope as CoreMapViewScope,
  type InfoBubbleEntry as CoreInfoBubbleEntry,
} from '@mapconductor/js-sdk-core';

/**
 * One bubble on a map: js-sdk-core's entry, whose content is the
 * server-rendered `<mc-info-bubble>` element itself, which the map view
 * positions where it belongs (js-sdk-vue's returns a Teleport target).
 */
export interface InfoBubbleEntry extends CoreInfoBubbleEntry {
  readonly markerId: string | null;
  readonly content: HTMLElement;
}

/**
 * The overlays on one map: js-sdk-core's `MapViewScope` (Android's core
 * `MapViewScope`), with the bubble elements' entries.
 */
export class MapViewScope extends CoreMapViewScope<InfoBubbleEntry> {}

/** Written by the server on every map view element (see {@link hostOf}). */
export const MAP_HOST_ATTR = 'data-mc-map';

const scopes = new WeakMap<Element, MapViewScope>();

/**
 * The Compose content scope of a map, found from the DOM instead of a context.
 *
 * Keyed by the map's element, and created on first request: children are often
 * upgraded before their map (they can be defined first, or appended later), so
 * neither side may depend on the other having run.
 */
export function scopeFor(host: Element): MapViewScope {
  let scope = scopes.get(host);
  if (!scope) {
    scope = new MapViewScope();
    scopes.set(host, scope);
  }
  return scope;
}

/**
 * The map an overlay element belongs to: `map="id"` when it is written outside
 * the map (a page's own overlays on a map persisted across pages), else the
 * nearest enclosing map. The marker attribute is written by the server, so it
 * is there before any element is upgraded.
 */
export function hostOf(child: Element): Element | null {
  const mapId = child.getAttribute('map');
  if (mapId) {
    const el = document.getElementById(mapId);
    return el?.hasAttribute(MAP_HOST_ATTR) ? el : null;
  }
  return child.parentElement?.closest(`[${MAP_HOST_ATTR}]`) ?? null;
}

/**
 * Runs `attach` once the current task's DOM moves are over, if `el` is still in
 * the document. ClientRouter puts the next page's body in (with its own copy of
 * a persisted map, same id) before moving the live map into its place; an
 * element that attached synchronously would find that copy.
 */
export function afterMoves(el: Element, attach: () => void): void {
  queueMicrotask(() => {
    if (el.isConnected) attach();
  });
}

/**
 * disconnectedCallback also fires when an element is only moved
 * (transition:persist, insertBefore). Tear down only if it is still out of the
 * document once the current task's moves are over.
 */
export function deferDisconnect(el: Element, teardown: () => void): void {
  queueMicrotask(() => {
    if (!el.isConnected) teardown();
  });
}

/** Element -> state, created on first request (from the element's attributes). */
export function lazyState<E extends Element, S>(cache: WeakMap<E, S>, el: E, create: (el: E) => S): S {
  let state = cache.get(el);
  if (!state) {
    state = create(el);
    cache.set(el, state);
  }
  return state;
}
