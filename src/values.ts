/**
 * Values a page builds where its HTML is written (a site generator's
 * templates, on the server) and hands to the elements as params, with the
 * same names and constructors as js-sdk-core (= Android):
 *
 * ```ts
 * import { ColorDefaultIcon, createGeoPoint, encodeParams } from '@mapconductor/js-elements/codec';
 * const params = encodeParams({
 *   position: createGeoPoint({ latitude: 36.2, longitude: 137.9 }),
 *   icon: new ColorDefaultIcon({ fillColor: '#2a7', label: 'A' }),
 * }); // <mc-marker params="…">
 * ```
 *
 * Imported on the server and in the browser.
 */
import {
  ColorDefaultIcon as CoreColorDefaultIcon,
  ImageDefaultIcon as CoreImageDefaultIcon,
  ImageIcon as CoreImageIcon,
  createGeoPoint,
  createGeoRectBounds,
  type GeoPoint,
  type GeoRectBounds,
  type MapCameraPosition,
} from '@mapconductor/js-sdk-core';
import { registerCodec, sendable } from './codec';

type LatLng = { latitude: number; longitude: number; altitude?: number };

registerCodec<GeoPoint>({
  name: 'GeoPoint',
  test: (v): v is GeoPoint =>
    typeof (v as GeoPoint)?.latitude === 'number' && typeof (v as GeoPoint)?.longitude === 'number' &&
    typeof (v as GeoPoint).equals === 'function',
  encode: (p) => ({ latitude: p.latitude, longitude: p.longitude, altitude: p.altitude }),
  decode: (v) => createGeoPoint(v as LatLng),
});

registerCodec<GeoRectBounds>({
  name: 'GeoRectBounds',
  test: (v): v is GeoRectBounds =>
    typeof v === 'object' && v !== null && 'southWest' in v && typeof (v as GeoRectBounds).contains === 'function',
  encode: (b) => ({ southWest: b.southWest, northEast: b.northEast }),
  decode: (v) => {
    const { southWest, northEast } = v as { southWest: GeoPoint | null; northEast: GeoPoint | null };
    return createGeoRectBounds({ southWest, northEast });
  },
});

registerCodec<MapCameraPosition>({
  name: 'MapCameraPosition',
  test: (v): v is MapCameraPosition =>
    typeof v === 'object' && v !== null && 'isZoomSpecified' in v && typeof (v as MapCameraPosition).resolvedOnto === 'function',
  // As the params of createMapCameraPosition; the browser normalizes them again.
  encode: (c) => ({
    position: c.position,
    zoom: c.isZoomSpecified ? c.zoom : undefined,
    bearing: c.isBearingSpecified ? c.bearing : undefined,
    tilt: c.isTiltSpecified ? c.tilt : undefined,
    paddings: c.paddings ?? undefined,
    fov: c.fov ?? undefined,
  }),
  decode: (v) => v as MapCameraPosition,
});

/** js-sdk-core's `ColorDefaultIcon`, usable on the server too. */
export const ColorDefaultIcon = sendable('ColorDefaultIcon', CoreColorDefaultIcon);
export type ColorDefaultIcon = CoreColorDefaultIcon;
/** js-sdk-core's `DefaultMarkerIcon` (= ColorDefaultIcon). */
export const DefaultMarkerIcon = ColorDefaultIcon;
export type DefaultMarkerIcon = CoreColorDefaultIcon;
/** js-sdk-core's `ImageDefaultIcon`. The image is given as a URL. */
export const ImageDefaultIcon = sendable('ImageDefaultIcon', CoreImageDefaultIcon);
export type ImageDefaultIcon = CoreImageDefaultIcon;
/** js-sdk-core's `ImageIcon`. The image is given as a URL. */
export const ImageIcon = sendable('ImageIcon', CoreImageIcon);
export type ImageIcon = CoreImageIcon;
/** js-sdk-core's `createDefaultIcon`. */
export const createDefaultIcon = (): ColorDefaultIcon => new ColorDefaultIcon();

export {
  createGeoPoint,
  createGeoRectBounds,
  createMapCameraPosition,
  fromLatLng,
  fromLngLat,
  MarkerAnimation,
  RasterLayerSource,
  MarkerTilingOptions,
  PolylineTilingOptions,
  CircleTilingOptions,
  PolygonTilingOptions,
  MapProjection,
} from '@mapconductor/js-sdk-core';

// ------------------------------------------------------------------ states
//
// `createMarkerState(...)` etc. in frontmatter (Android's `Markers(states)`):
// sent as the params they were made from; the browser builds its own state.

function stateCodec(
  name: string,
  test: (v: Record<string, unknown>) => boolean,
  fields: readonly string[],
  callbacks: readonly string[],
): void {
  registerCodec<Record<string, unknown>>({
    name,
    test: (v): v is Record<string, unknown> =>
      typeof v === 'object' && v !== null && typeof (v as { asObservable?: unknown }).asObservable === 'function' &&
      test(v as Record<string, unknown>),
    encode: (state) => {
      for (const cb of callbacks) {
        if (state[cb]) {
          throw new Error(
            `MapConductor: ${name}.${cb} cannot be sent in params (they are written on the server). ` +
              'Set it from a <script> on the state the browser holds (getMarkerState(id), getMarkers(id).states).',
          );
        }
      }
      const out: Record<string, unknown> = {};
      for (const f of fields) if (state[f] !== undefined) out[f] = state[f];
      return out;
    },
    decode: (params) => params as Record<string, unknown>,
  });
}

stateCodec('MarkerState', (v) => 'draggable' in v && 'position' in v,
  ['id', 'position', 'icon', 'zIndex', 'clickable', 'draggable', 'animation', 'extra'],
  ['onClick', 'onDragStart', 'onDrag', 'onDragEnd', 'onAnimateStart', 'onAnimateEnd', 'onAdded']);
stateCodec('CircleState', (v) => 'radiusMeters' in v,
  ['id', 'center', 'radiusMeters', 'strokeColor', 'strokeWidth', 'fillColor', 'zIndex', 'geodesic', 'clickable', 'extra'],
  ['onClick', 'onAdded']);
stateCodec('RectangleState', (v) => 'bounds' in v && 'polygon' in v,
  ['id', 'bounds', 'strokeColor', 'strokeWidth', 'fillColor', 'zIndex', 'clickable', 'extra'],
  ['onClick']);
stateCodec('GroundImageState', (v) => 'imageUrl' in v,
  ['id', 'bounds', 'imageUrl', 'opacity', 'tileSize', 'clickable', 'extra'],
  ['onClick']);
stateCodec('RasterLayerState', (v) => 'source' in v && 'userAgent' in v,
  ['id', 'source', 'opacity', 'visible', 'zIndex', 'userAgent', 'extraHeaders', 'debug'],
  []);
stateCodec('PolygonState', (v) => 'holes' in v && 'points' in v,
  ['id', 'points', 'holes', 'strokeColor', 'strokeWidth', 'fillColor', 'zIndex', 'geodesic', 'clickable', 'extra'],
  ['onClick', 'onAdded']);
stateCodec('PolylineState', (v) => 'points' in v && !('holes' in v),
  ['id', 'points', 'strokeColor', 'strokeWidth', 'zIndex', 'geodesic', 'clickable', 'extra'],
  ['onClick', 'onAdded']);

export {
  createMarkerState,
  createCircleState,
  createPolylineState,
  createPolygonState,
  createRectangleState,
  createGroundImageState,
  createRasterLayerState,
} from '@mapconductor/js-sdk-core';
