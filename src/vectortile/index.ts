/**
 * `@mapconductor/js-elements/vectortile`: defines the element (the
 * component's script imports it) and what a page script uses.
 */
import { VectorTileLayerElement } from './VectorTileLayerElement';

if (!customElements.get('mc-vector-tile-layer')) customElements.define('mc-vector-tile-layer', VectorTileLayerElement);

/** `<VectorTileLayer id>`: `.styleDocument`, `.rules`, `.opacity`, `.visible`, `.asBasemap`, `.onDiagnostics`, ... */
export function getVectorTileLayer(id: string): VectorTileLayerElement {
  const el = document.getElementById(id);
  if (!el || el.localName !== 'mc-vector-tile-layer') throw new Error(`MapConductor: no <mc-vector-tile-layer id="${id}"> in this page`);
  return el as VectorTileLayerElement;
}

export { VectorTileLayerElement };
export type { VectorTileLayerParams } from './VectorTileLayerElement';
export * from '@mapconductor/js-vectortile';
