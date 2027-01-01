/**
 * MapKitMapDesign across the server/browser boundary, so a page writes
 * `mapDesignType={MapKitMapDesign.Hybrid}` as on iOS / React / Vue.
 *
 * js-for-mapkit has no `./state` entry, so the server gets this stand-in (the
 * same shape and the same constants as js-for-mapkit's MapKitMapDesign) and
 * the codec here only encodes. The browser half, which rebuilds the real
 * design, is registered by MapKitMapViewElement.
 */
import { registerCodec } from '@mapconductor/js-elements/codec';
import type { AttributionRule } from '@mapconductor/js-sdk-core';

/** Server-side MapKitMapDesign: js-for-mapkit's constants, by id. */
export class MapKitMapDesign {
  constructor(
    readonly id: string,
    readonly attributionRules: readonly AttributionRule[] = [],
  ) {}

  getValue(): string { return this.id; }

  static readonly Standard = new MapKitMapDesign('standard');
  static readonly Satellite = new MapKitMapDesign('satellite');
  static readonly Hybrid = new MapKitMapDesign('hybrid');
  static readonly SatelliteFlyover = new MapKitMapDesign('satelliteFlyover');
  static readonly HybridFlyover = new MapKitMapDesign('hybridFlyover');
  static readonly MutedStandard = new MapKitMapDesign('mutedStandard');
}

export const MAPKIT_MAP_DESIGN_CODEC = 'MapKitMapDesign';

/** What the codec carries. MapKit JS draws only its own map types, so the id names one. */
export interface EncodedMapKitMapDesign {
  id: string;
  attributionRules: readonly AttributionRule[];
}

/** Structural: encodes this stand-in and js-for-mapkit's design alike. */
export const encodeMapKitMapDesign = (d: { id: string; attributionRules: readonly AttributionRule[] }): EncodedMapKitMapDesign => ({
  id: d.id,
  attributionRules: d.attributionRules,
});

registerCodec<MapKitMapDesign>({
  name: MAPKIT_MAP_DESIGN_CODEC,
  test: (v): v is MapKitMapDesign => v instanceof MapKitMapDesign,
  encode: encodeMapKitMapDesign,
});
