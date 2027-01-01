/**
 * `@mapconductor/js-elements`: MapConductor's Custom Elements (`<mc-marker>`,
 * `<mc-circle>`, `<mc-info-bubble>`, …) and what a page script uses to reach
 * the states they draw.
 *
 * ```ts
 * import { getMarkerState, getMapView } from '@mapconductor/js-elements';
 * const castle = getMarkerState('castle');      // the MarkerState the map draws
 * castle.onClick = () => { castle.position = ...; };
 * getMapView('map').onMapClick = (point) => { ... };
 * ```
 *
 * Importing it defines the overlay elements. A map view element comes from its
 * provider's entry (`@mapconductor/js-elements/maplibre`, …).
 */
import type {
  CircleState,
  GroundImageState,
  MapDesignTypeInterface,
  MapViewStateInterface,
  MarkerState,
  PolygonState,
  PolylineState,
  RasterLayerState,
  RectangleState,
} from '@mapconductor/js-sdk-core';
import './values';
import {
  circleKind,
  defineCollectionElement,
  defineOverlayElement,
  groundImageKind,
  markerKind,
  polygonKind,
  polylineKind,
  rasterLayerKind,
  rectangleKind,
} from './overlays';
import { InfoBubbleElement, setMarkerResolver } from './InfoBubbleElement';
import { MAP_HOST_ATTR } from './scope';
import { ResetButtonElement } from './ResetButtonElement';
import type { AddProgressCallbacks } from './AddProgress';
import type { MapViewElement } from './MapViewElement';

const marker = defineOverlayElement(markerKind);
const circle = defineOverlayElement(circleKind);
const polyline = defineOverlayElement(polylineKind);
const polygon = defineOverlayElement(polygonKind);
const rectangle = defineOverlayElement(rectangleKind);
const groundImage = defineOverlayElement(groundImageKind);
const rasterLayer = defineOverlayElement(rasterLayerKind);

function define(name: string, ctor: CustomElementConstructor): void {
  if (!customElements.get(name)) customElements.define(name, ctor);
}

// Order does not matter: an overlay finds its map through scopeFor(), not the map's element class.
define('mc-reset-button', ResetButtonElement);
define('mc-marker', marker.element);
define('mc-markers', defineCollectionElement(markerKind));
define('mc-circle', circle.element);
define('mc-circles', defineCollectionElement(circleKind));
define('mc-polyline', polyline.element);
define('mc-polylines', defineCollectionElement(polylineKind));
define('mc-polygon', polygon.element);
define('mc-polygons', defineCollectionElement(polygonKind));
define('mc-rectangle', rectangle.element);
define('mc-rectangles', defineCollectionElement(rectangleKind));
define('mc-ground-image', groundImage.element);
define('mc-raster-layer', rasterLayer.element);
define('mc-info-bubble', InfoBubbleElement);

function byId(id: string, tag: string): Element {
  const el = document.getElementById(id);
  if (!el || el.localName !== tag) throw new Error(`MapConductor: no <${tag} id="${id}"> in this page`);
  return el;
}

setMarkerResolver((id) => {
  const el = document.getElementById(id);
  if (el?.localName === 'mc-marker') return marker.stateOf(el);
  // One of the markers of a <mc-markers> (a block's `Markers { source }`).
  for (const markers of document.querySelectorAll('mc-markers')) {
    const state = (markers as unknown as { stateById?(id: string): MarkerState | null }).stateById?.(id);
    if (state) return state;
  }
  return null;
});

/** The MarkerState of `<Marker id>`: the object the map draws (Android's `MarkerState`). */
export const getMarkerState = (id: string): MarkerState => marker.stateOf(byId(id, 'mc-marker'));
export const getCircleState = (id: string): CircleState => circle.stateOf(byId(id, 'mc-circle'));
export const getPolylineState = (id: string): PolylineState => polyline.stateOf(byId(id, 'mc-polyline'));
export const getPolygonState = (id: string): PolygonState => polygon.stateOf(byId(id, 'mc-polygon'));
export const getRectangleState = (id: string): RectangleState => rectangle.stateOf(byId(id, 'mc-rectangle'));
export const getGroundImageState = (id: string): GroundImageState => groundImage.stateOf(byId(id, 'mc-ground-image'));
export const getRasterLayerState = (id: string): RasterLayerState => rasterLayer.stateOf(byId(id, 'mc-raster-layer'));

/** `<InfoBubble id>`: assign `.marker = markerState` to anchor it to a marker a script holds (null hides it). */
export const getInfoBubble = (id: string) => byId(id, 'mc-info-bubble') as InfoBubbleElement;

/** `<Markers id>` etc.: assign `.states = [...]` (states created with createMarkerState). */
/**
 * `<Markers id>` etc.: assign `.states = [...]` (states made with createMarkerState).
 * Set onAddStart / onAddProgress / onAddEnd before the states they should report.
 */
export interface OverlayCollectionElement<S> extends HTMLElement, AddProgressCallbacks {
  states: Iterable<S>;
}
export const getMarkers = (id: string) => byId(id, 'mc-markers') as OverlayCollectionElement<MarkerState>;
export const getCircles = (id: string) => byId(id, 'mc-circles') as OverlayCollectionElement<CircleState>;
export const getPolylines = (id: string) => byId(id, 'mc-polylines') as OverlayCollectionElement<PolylineState>;
export const getPolygons = (id: string) => byId(id, 'mc-polygons') as OverlayCollectionElement<PolygonState>;
export const getRectangles = (id: string) => byId(id, 'mc-rectangles') as OverlayCollectionElement<RectangleState>;

function mapView(id: string): MapViewElement {
  const el = document.getElementById(id);
  if (!el?.hasAttribute(MAP_HOST_ATTR)) throw new Error(`MapConductor: no map view with id="${id}" in this page`);
  return el as MapViewElement;
}

/**
 * The map view element: callbacks (`onMapClick`, `onCameraMove`, ...), props a
 * script changes (`mapStyle`, `cameraRestriction`, ...) and `loaded`.
 */
export function getMapView<E extends MapViewElement = MapViewElement>(id: string): E {
  return mapView(id) as E;
}

/** The MapViewState of `<XxxMapView id>`: `moveCameraTo`, `mapDesignType`, ... */
export function getMapViewState<S extends MapViewStateInterface<MapDesignTypeInterface<unknown>>>(id: string): S {
  return mapView(id).state as S;
}

export * from './values';
export { MapViewElement, type MapViewParams, type MapViewHostController } from './MapViewElement';
export { InfoBubbleElement } from './InfoBubbleElement';
export type { AddProgressCallbacks } from './AddProgress';
export { scopeFor, hostOf, afterMoves, deferDisconnect, lazyState, MAP_HOST_ATTR, MapViewScope, type InfoBubbleEntry } from './scope';
export { MapLayerElement, withMapController } from './MapLayerElement';
export { OwnedOverlays } from '@mapconductor/js-sdk-core';
export { AddProgress } from './AddProgress';
export { registerCodec, decodeParams, type Codec } from './codec';
export { ResetButtonElement, type ResetButtonParams } from './ResetButtonElement';
