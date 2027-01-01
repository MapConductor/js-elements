/** `@mapconductor/js-elements/leaflet`: defines the map element. Import it where a map view is used. */
// Leaflet's CSS (and its marker images), as react-for-leaflet's / vue-for-leaflet's style.css.
import '@mapconductor/js-for-leaflet/style.css';
import { LeafletMapViewElement } from './LeafletMapViewElement';

if (!customElements.get('mc-leaflet-map-view')) customElements.define('mc-leaflet-map-view', LeafletMapViewElement);

export { LeafletMapViewElement };
// In the browser, the real design class: what a page script assigns to `state.mapDesignType`.
export { LeafletDesign } from '@mapconductor/js-for-leaflet';
export type { LeafletMapViewStateInterface } from '@mapconductor/js-for-leaflet';
