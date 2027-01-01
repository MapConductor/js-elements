/**
 * `@mapconductor/js-elements/pmtiles`: defines the element and what a page script uses.
 */
import { PMTilesRasterLayerElement } from './PMTilesRasterLayerElement';

if (!customElements.get('mc-pmtiles-raster-layer')) customElements.define('mc-pmtiles-raster-layer', PMTilesRasterLayerElement);

/** `<PMTilesRasterLayer id>`: `.url`, `.opacity`, `.visible`, `.zIndex`, `.onError`, `.state`, ... */
export function getPMTilesRasterLayer(id: string): PMTilesRasterLayerElement {
  const el = document.getElementById(id);
  if (!el || el.localName !== 'mc-pmtiles-raster-layer') throw new Error(`MapConductor: no <mc-pmtiles-raster-layer id="${id}"> in this page`);
  return el as PMTilesRasterLayerElement;
}

export { PMTilesRasterLayerElement };
export type { PMTilesRasterLayerParams } from './PMTilesRasterLayerElement';
export * from '@mapconductor/js-pmtiles';
