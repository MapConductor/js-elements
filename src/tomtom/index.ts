/**
 * `@mapconductor/js-elements/tomtom`: defines the map elements. Import it where a map view is used.
 * MapLibre GL v6 loads its worker from a URL, which the integration registers
 * (`setWorkerUrl`) before the first map: the URL depends on how it ships files.
 * No CSS import: the TomTom Orbis SDK loads MapLibre's CSS from its CDN (vue-for-tomtom).
 */
import { TomTomMapViewElement, TomTomMapView2DElement } from './TomTomMapViewElement';

if (!customElements.get('mc-tomtom-map-view')) customElements.define('mc-tomtom-map-view', TomTomMapViewElement);
if (!customElements.get('mc-tomtom-map-view-2d')) customElements.define('mc-tomtom-map-view-2d', TomTomMapView2DElement);

export { TomTomMapViewElement, TomTomMapView2DElement };
export { TomTomDesign } from './design';
export type { TomTomViewStateInterface } from '@mapconductor/js-for-tomtom';
