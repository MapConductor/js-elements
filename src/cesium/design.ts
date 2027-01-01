/**
 * CesiumDesign across the server/browser boundary, so a page writes
 * `mapDesignType={CesiumDesign.None}` as on Android / React / Vue.
 *
 * js-for-cesium has no `./state` entry, and its designs hold a Cesium
 * ImageryProvider, which cannot be made on the server (nor sent as JSON). So
 * the server gets this stand-in, carrying the design's id and attribution
 * only, and the codec here only encodes. The browser half, registered by
 * CesiumMapViewElement, gives back the built-in design with that id.
 */
import { registerCodec } from '@mapconductor/js-elements/codec';
import type { AttributionRule } from '@mapconductor/js-sdk-core';

/** Server-side CesiumDesign: js-for-cesium's constants, by id (no imagery provider). */
export class CesiumDesign {
  readonly id: string;
  readonly attributionRules: readonly AttributionRule[];

  constructor({ id, attributionRules = [] }: { id: string; attributionRules?: readonly AttributionRule[] }) {
    this.id = id;
    this.attributionRules = attributionRules;
  }

  getValue(): string { return this.id; }

  /** OpenStreetMap imagery (js-for-cesium's CesiumDesign.Default). */
  static readonly Default = new CesiumDesign({ id: 'openstreetmap' });
  /** No base imagery. */
  static readonly None = new CesiumDesign({ id: 'none' });
}

export const CESIUM_DESIGN_CODEC = 'CesiumDesign';

/** What the codec carries: the id of a built-in design (it chooses the imagery). */
export interface EncodedCesiumDesign {
  id: string;
}

/** Structural: encodes this stand-in and js-for-cesium's design alike. */
export const encodeCesiumDesign = (d: { id: string }): EncodedCesiumDesign => ({ id: d.id });

registerCodec<CesiumDesign>({
  name: CESIUM_DESIGN_CODEC,
  test: (v): v is CesiumDesign => v instanceof CesiumDesign,
  encode: encodeCesiumDesign,
});
