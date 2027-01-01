/**
 * `@mapconductor/js-elements/geojson`: defines the elements and what a page script uses.
 */
import { GeoJSONFeatureElement, GeoJSONFeaturesElement, GeoJSONLayerElement } from './GeoJSONLayerElement';

const define = (name: string, ctor: CustomElementConstructor) => {
  if (!customElements.get(name)) customElements.define(name, ctor);
};
define('mc-geojson-layer', GeoJSONLayerElement);
define('mc-geojson-feature', GeoJSONFeatureElement);
define('mc-geojson-features', GeoJSONFeaturesElement);

function byId<T extends Element>(id: string, tag: string): T {
  const el = document.getElementById(id);
  if (!el || el.localName !== tag) throw new Error(`MapConductor: no <${tag} id="${id}"> in this page`);
  return el as unknown as T;
}

/** `<GeoJSONLayer id>`: `.state`, `.features`, `.refresh()`. */
export const getGeoJSONLayer = (id: string) => byId<GeoJSONLayerElement>(id, 'mc-geojson-layer');
/** `<GeoJSONFeature id>`'s state. */
export const getGeoJSONFeatureState = (id: string) => byId<GeoJSONFeatureElement>(id, 'mc-geojson-feature').state;
/** `<GeoJSONFeatures id>`: `.states = [...]`. */
export const getGeoJSONFeatures = (id: string) => byId<GeoJSONFeaturesElement>(id, 'mc-geojson-features');

export { GeoJSONLayerElement, GeoJSONFeatureElement, GeoJSONFeaturesElement };
export type { GeoJSONLayerParams } from './GeoJSONLayerElement';
export * from '@mapconductor/js-geojson';
