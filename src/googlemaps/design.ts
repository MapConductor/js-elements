/**
 * GoogleMapDesign across the server/browser boundary, so a page writes
 * `mapDesignType={GoogleMapDesign.Satellite}` as on Android / React / Vue.
 * Imports js-for-googlemaps's `./state` entry only: no Maps JS API on the server.
 *
 * Google's designs are plain objects (`{ id, getValue }`), not class instances,
 * so the codec recognises them by shape: what GoogleMapDesign / Create make.
 */
import { GoogleMapDesign, type GoogleMapDesignType } from '@mapconductor/js-for-googlemaps/state';
import { registerCodec } from '@mapconductor/js-elements/codec';
import type { AttributionRule } from '@mapconductor/js-sdk-core';

const builtIn = new Set<unknown>();
for (const value of Object.values(GoogleMapDesign)) {
  if (typeof value === 'object' && value !== null) builtIn.add(value);
}

const DESIGN_KEYS = new Set(['id', 'getValue', 'attributionRules']);

/** A built-in design, or one made by GoogleMapDesign.Create (whose getValue() is its id). */
function isGoogleMapDesign(v: unknown): v is GoogleMapDesignType {
  if (builtIn.has(v)) return true;
  if (typeof v !== 'object' || v === null || Object.getPrototypeOf(v) !== Object.prototype) return false;
  const d = v as Partial<GoogleMapDesignType>;
  return (
    Object.keys(v).every((k) => DESIGN_KEYS.has(k)) &&
    typeof d.id === 'string' &&
    typeof d.getValue === 'function' &&
    d.getValue() === d.id
  );
}

/** What the codec carries: Create's arguments. */
export interface EncodedGoogleMapDesign {
  id: string;
  attributionRules?: readonly AttributionRule[];
}

registerCodec<GoogleMapDesignType>({
  name: 'GoogleMapDesign',
  test: isGoogleMapDesign,
  encode: (d): EncodedGoogleMapDesign => ({ id: d.id, attributionRules: d.attributionRules ?? [] }),
  // Create gives back the built-in object for a built-in id without rules
  // (identity matters to `===` checks in apps).
  decode: (v) => {
    const { id, attributionRules } = v as EncodedGoogleMapDesign;
    return GoogleMapDesign.Create(id, attributionRules ?? []);
  },
});

export { GoogleMapDesign };
export type { GoogleMapDesignType };
