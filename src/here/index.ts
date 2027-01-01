/**
 * `@mapconductor/js-elements/here`: defines the map element. Import it where a map view is used.
 * The HERE scripts and their CSS come from HERE's CDN when the first map is created.
 */
import { HereMapViewElement } from './HereMapViewElement';

if (!customElements.get('mc-here-map-view')) customElements.define('mc-here-map-view', HereMapViewElement);

export { HereMapViewElement };
export { HereMapDesign } from './design';
export type { HereViewStateInterface } from '@mapconductor/js-for-here';
