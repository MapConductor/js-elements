/**
 * `@mapconductor/js-elements/geopackage`: defines the element and what a page script uses.
 */
import { GeoPackageRasterLayerElement } from './GeoPackageRasterLayerElement';

if (!customElements.get('mc-geopackage-raster-layer')) customElements.define('mc-geopackage-raster-layer', GeoPackageRasterLayerElement);

/** `<GeoPackageRasterLayer id>`: `.url`, `.table`, `.opacity`, `.visible`, `.zIndex`, `.onError`, `.state`, ... */
export function getGeoPackageRasterLayer(id: string): GeoPackageRasterLayerElement {
  const el = document.getElementById(id);
  if (!el || el.localName !== 'mc-geopackage-raster-layer') throw new Error(`MapConductor: no <mc-geopackage-raster-layer id="${id}"> in this page`);
  return el as GeoPackageRasterLayerElement;
}

export { GeoPackageRasterLayerElement };
export type { GeoPackageRasterLayerParams } from './GeoPackageRasterLayerElement';
export * from '@mapconductor/js-geopackage';
