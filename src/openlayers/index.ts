/** `@mapconductor/js-elements/openlayers`: defines the map element. Import it where a map view is used. */
// ol.css plus `.ol-map` sizing, as react-for-openlayers's / vue-for-openlayers's style.css.
import '@mapconductor/js-for-openlayers/style.css';
import { OpenLayersMapViewElement } from './OpenLayersMapViewElement';

if (!customElements.get('mc-openlayers-map-view')) customElements.define('mc-openlayers-map-view', OpenLayersMapViewElement);

export { OpenLayersMapViewElement };
// In the browser, the real design class: what a page script assigns to `state.mapDesignType`.
export { OpenLayersDesign } from '@mapconductor/js-for-openlayers';
export type { OpenLayersMapViewStateInterface } from '@mapconductor/js-for-openlayers';
