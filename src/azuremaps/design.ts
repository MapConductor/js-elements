/**
 * AzureMapsDesign across the server/browser boundary, so a page writes
 * `mapDesignType={AzureMapsDesign.Night}` as on Android / React / Vue.
 *
 * js-for-azuremaps has no `./state` entry: its main entry imports
 * azure-maps-control, which needs a browser. So the server gets this stand-in
 * (the same shape and the same constants as js-for-azuremaps' AzureMapsDesign)
 * and the codec here only encodes. The browser half, which rebuilds the real
 * design, is registered by AzureMapsMapViewElement.
 */
import { registerCodec } from '@mapconductor/js-elements/codec';
import type { AttributionRule } from '@mapconductor/js-sdk-core';

/** Server-side AzureMapsDesign: js-for-azuremaps' constants, by id and style name. */
export class AzureMapsDesign {
  constructor(
    readonly id: string,
    readonly style: string,
    readonly attributionRules: readonly AttributionRule[] = [],
  ) {}

  getValue(): string { return this.style; }

  static readonly Road = new AzureMapsDesign('road', 'road');
  static readonly RoadShadedRelief = new AzureMapsDesign('road_shaded_relief', 'road_shaded_relief');
  static readonly Blank = new AzureMapsDesign('blank', 'blank');
  static readonly BlankAccessible = new AzureMapsDesign('blank_accessible', 'blank_accessible');
  static readonly Satellite = new AzureMapsDesign('satellite', 'satellite');
  static readonly SatelliteRoadLabels = new AzureMapsDesign('satellite_road_labels', 'satellite_road_labels');
  static readonly GrayscaleDark = new AzureMapsDesign('grayscale_dark', 'grayscale_dark');
  static readonly GrayscaleLight = new AzureMapsDesign('grayscale_light', 'grayscale_light');
  static readonly Night = new AzureMapsDesign('night', 'night');
  static readonly HighContrastDark = new AzureMapsDesign('high_contrast_dark', 'high_contrast_dark');
  static readonly HighContrastLight = new AzureMapsDesign('high_contrast_light', 'high_contrast_light');
}

export const AZURE_MAPS_DESIGN_CODEC = 'AzureMapsDesign';

/** What the codec carries: enough to rebuild any design in the browser. */
export interface EncodedAzureMapsDesign {
  id: string;
  style: string;
  attributionRules: readonly AttributionRule[];
}

/** Structural: encodes this stand-in and js-for-azuremaps' design alike. */
export const encodeAzureMapsDesign = (d: { id: string; style: string; attributionRules: readonly AttributionRule[] }): EncodedAzureMapsDesign => ({
  id: d.id,
  style: d.style,
  attributionRules: d.attributionRules,
});

registerCodec<AzureMapsDesign>({
  name: AZURE_MAPS_DESIGN_CODEC,
  test: (v): v is AzureMapsDesign => v instanceof AzureMapsDesign,
  encode: encodeAzureMapsDesign,
});
