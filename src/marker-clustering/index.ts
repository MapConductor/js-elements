/**
 * `@mapconductor/js-elements/marker-clustering`: defines the element (the
 * component's script imports it) and what a page script uses.
 */
import { MarkerClusterGroupElement } from './MarkerClusterGroupElement';

if (!customElements.get('mc-marker-cluster-group')) {
  customElements.define('mc-marker-cluster-group', MarkerClusterGroupElement);
}

/**
 * `<MarkerClusterGroup id>`: `.markers = [...]`, the callbacks
 * (`.clusterIconProvider`, `.onClusterClick`, `.prepareExpand`, ...),
 * `.debugHullPolygons`, `.options`.
 */
export function getMarkerClusterGroup(id: string): MarkerClusterGroupElement {
  const el = document.getElementById(id);
  if (!el || el.localName !== 'mc-marker-cluster-group') {
    throw new Error(`MapConductor: no <mc-marker-cluster-group id="${id}"> in this page`);
  }
  return el as MarkerClusterGroupElement;
}

export {
  MarkerClusterGroupElement,
  DEFAULT_SPIDERFY_LEG_COLOR,
  DEFAULT_SPIDERFY_LEG_WIDTH,
  type MarkerClusterGroupParams,
  type MarkerClusterGroupOptions,
} from './MarkerClusterGroupElement';
export * from '@mapconductor/js-marker-clustering';
