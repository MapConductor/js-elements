/** `@mapconductor/js-elements/arcgis`: defines the map elements. Import it where a map view is used. */
import '@arcgis/core/assets/esri/themes/light/main.css';
import { ArcGISMapViewElement, ArcGISMapView2DElement } from './ArcGISMapViewElement';

if (!customElements.get('mc-arcgis-map-view')) customElements.define('mc-arcgis-map-view', ArcGISMapViewElement);
if (!customElements.get('mc-arcgis-map-view-2d')) customElements.define('mc-arcgis-map-view-2d', ArcGISMapView2DElement);

export { ArcGISMapViewElement, ArcGISMapView2DElement };
export { ArcGISDesign } from './design';
export type { ArcGISMapViewStateInterface } from '@mapconductor/js-for-arcgis';
