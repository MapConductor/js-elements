/** `@mapconductor/js-elements/cesium`: defines the map element. Import it where a map view is used. */
// Cesium's Widgets/widgets.css (vue-for-cesium's / react-for-cesium's style.css).
import '@mapconductor/js-for-cesium/style.css';
import { VERSION } from 'cesium';
import { CesiumMapViewElement } from './CesiumMapViewElement';

declare module 'cesium' {
  /** The release, e.g. '1.148.1'. Exported by Cesium.js but missing from its typings. */
  export const VERSION: string;
}

declare global {
  interface Window {
    CESIUM_BASE_URL?: string;
  }
}

// Cesium loads its Workers, Assets and Widgets from CESIUM_BASE_URL when the
// first viewer needs them (read then, not at import). React / Vue ask the app
// to serve Build/Cesium itself; here they come from Cesium's CDN, the same
// release as the installed one. A site that serves them sets CESIUM_BASE_URL
// before this script runs.
window.CESIUM_BASE_URL ??= `https://cesium.com/downloads/cesiumjs/releases/${VERSION}/Build/Cesium/`;

if (!customElements.get('mc-cesium-map-view')) customElements.define('mc-cesium-map-view', CesiumMapViewElement);

export { CesiumMapViewElement };
export type { CesiumViewerOptions } from './CesiumMapViewElement';
// The real design in the browser: what `state.mapDesignType` holds and compares `===` with.
export { CesiumDesign } from '@mapconductor/js-for-cesium';
export type { CesiumMapViewStateInterface } from '@mapconductor/js-for-cesium';
