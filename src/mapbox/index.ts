/** `@mapconductor/js-elements/mapbox`: defines the map elements. Import it where a map view is used. */
import '@mapconductor/js-for-mapbox/style.css';
import { MapboxMapViewElement, MapboxMapView2DElement } from './MapboxMapViewElement';

if (!customElements.get('mc-mapbox-map-view')) customElements.define('mc-mapbox-map-view', MapboxMapViewElement);
if (!customElements.get('mc-mapbox-map-view-2d')) customElements.define('mc-mapbox-map-view-2d', MapboxMapView2DElement);

export { MapboxMapViewElement, MapboxMapView2DElement };
export { MapboxDesign } from './design';
export type { MapboxViewStateInterface } from '@mapconductor/js-for-mapbox';
