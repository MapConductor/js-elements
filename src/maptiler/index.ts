/** `@mapconductor/js-elements/maptiler`: defines the map elements. Import it where a map view is used.
 * MapLibre GL v6 loads its worker from a URL, which the integration registers
 * (`setWorkerUrl`) before the first map: the URL depends on how it ships files. */
import '@mapconductor/js-for-maptiler/style.css';
import { MapTilerMapViewElement, MapTilerMapView2DElement } from './MapTilerMapViewElement';

if (!customElements.get('mc-maptiler-map-view')) customElements.define('mc-maptiler-map-view', MapTilerMapViewElement);
if (!customElements.get('mc-maptiler-map-view-2d')) customElements.define('mc-maptiler-map-view-2d', MapTilerMapView2DElement);

export { MapTilerMapViewElement, MapTilerMapView2DElement };
export { MapTilerDesign } from './design';
export type { MapTilerViewStateInterface } from '@mapconductor/js-for-maptiler';
