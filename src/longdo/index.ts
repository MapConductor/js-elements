/**
 * `@mapconductor/js-elements/longdo`: defines the map elements. Import it where a map view is used.
 * No CSS import: Longdo Map API3 loads MapLibre GL JS and its CSS from api.longdo.com (vue-for-longdo).
 */
import { LongdoMapViewElement, LongdoMapView2DElement } from './LongdoMapViewElement';

if (!customElements.get('mc-longdo-map-view')) customElements.define('mc-longdo-map-view', LongdoMapViewElement);
if (!customElements.get('mc-longdo-map-view-2d')) customElements.define('mc-longdo-map-view-2d', LongdoMapView2DElement);

export { LongdoMapViewElement, LongdoMapView2DElement };
export { LongdoDesign } from './design';
export type { LongdoViewStateInterface } from '@mapconductor/js-for-longdo';
