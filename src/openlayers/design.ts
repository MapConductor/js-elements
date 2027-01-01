/**
 * OpenLayersDesign across the server/browser boundary, so a page writes
 * `mapDesignType={OpenLayersDesign.OpenStreetMap}` as on Android / React / Vue.
 *
 * js-for-openlayers has no `./state` entry, and a design holds an OpenLayers
 * tile source (an `ol` object, built at import). So the server gets the
 * constants by id only; the browser half of the codec (in
 * OpenLayersMapViewElement.ts) turns them into js-for-openlayers' objects.
 * A design with a tile source of its own is set from a page script
 * (`state.mapDesignType = new OpenLayersDesign({ ... })`).
 */
import { registerCodec } from '@mapconductor/js-elements/codec';

/** What the codec carries: the id of one of js-for-openlayers' constants. */
export type EncodedOpenLayersDesign = { id: string };

export const OPENLAYERS_DESIGN_CODEC = 'OpenLayersDesign';

/** js-for-openlayers' OpenLayersDesign constants, by id (no OpenLayers). */
export class OpenLayersDesign {
  private constructor(readonly id: string) {}

  getValue(): string { return this.id; }

  static readonly OpenStreetMap: OpenLayersDesign = new OpenLayersDesign('openstreetmap');
  static readonly None: OpenLayersDesign = new OpenLayersDesign('none');
}

// The server half (no decode): the browser half registered by the element completes it.
registerCodec<OpenLayersDesign>({
  name: OPENLAYERS_DESIGN_CODEC,
  test: (v): v is OpenLayersDesign => v instanceof OpenLayersDesign,
  encode: (d): EncodedOpenLayersDesign => ({ id: d.id }),
});
