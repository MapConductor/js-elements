/**
 * `@mapconductor/js-elements/kml`: defines the elements and what a page script uses.
 */
import { KMLFeatureElement, KMLFeaturesElement, KMLLayerElement } from './KMLLayerElement';

const define = (name: string, ctor: CustomElementConstructor) => {
  if (!customElements.get(name)) customElements.define(name, ctor);
};
define('mc-kml-layer', KMLLayerElement);
define('mc-kml-feature', KMLFeatureElement);
define('mc-kml-features', KMLFeaturesElement);

function byId<T extends Element>(id: string, tag: string): T {
  const el = document.getElementById(id);
  if (!el || el.localName !== tag) throw new Error(`MapConductor: no <${tag} id="${id}"> in this page`);
  return el as unknown as T;
}

/** `<KMLLayer id>`: `.state`, `.features`, `.refresh()`. */
export const getKMLLayer = (id: string) => byId<KMLLayerElement>(id, 'mc-kml-layer');
/** `<KMLFeature id>`'s state. */
export const getKMLFeatureState = (id: string) => byId<KMLFeatureElement>(id, 'mc-kml-feature').state;
/** `<KMLFeatures id>`: `.states = [...]`. */
export const getKMLFeatures = (id: string) => byId<KMLFeaturesElement>(id, 'mc-kml-features');

export { KMLLayerElement, KMLFeatureElement, KMLFeaturesElement };
export type { KMLLayerParams } from './KMLLayerElement';
export * from '@mapconductor/js-kml';
