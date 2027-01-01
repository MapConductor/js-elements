/** `@mapconductor/js-elements/maplibre`: defines the map elements. Import it where a map view is used. */
import '@mapconductor/js-for-maplibre/style.css';
import { MapLibreMapViewElement, MapLibreMapView2DElement } from './MapLibreMapViewElement';

if (!customElements.get('mc-maplibre-map-view')) customElements.define('mc-maplibre-map-view', MapLibreMapViewElement);
if (!customElements.get('mc-maplibre-map-view-2d')) customElements.define('mc-maplibre-map-view-2d', MapLibreMapView2DElement);

export { MapLibreMapViewElement, MapLibreMapView2DElement };
export { MapLibreDesign } from './design';
export type { MapLibreViewStateInterface } from '@mapconductor/js-for-maplibre';
