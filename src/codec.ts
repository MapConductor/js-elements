/**
 * Values that cross from the page's HTML (written on the server) to the
 * elements (browser) as one JSON attribute, `params`.
 *
 * Plain data passes as JSON. Class instances -- marker icons, map designs,
 * bounds -- do not survive JSON.stringify, so each kind registers a codec:
 * the server writes `{ "$mc": name, "v": encoded }` and the browser rebuilds
 * the instance from it. This is what lets a page write the same expressions
 * as Android (`icon={new ColorDefaultIcon({ fillColor: '#f00' })}`,
 * `mapDesignType={MapLibreDesign.OsmBrightJa}`).
 *
 * Imported on both sides. Must not touch the DOM at import time.
 */

export interface Codec<T = unknown> {
  /** Name written into the JSON. Stable: it is part of the HTML a site ships. */
  readonly name: string;
  test(value: unknown): value is T;
  encode(value: T): unknown;
  /** Browser side only. */
  decode?(encoded: unknown): T;
}

const TAG = '$mc';
const codecs = new Map<string, Codec>();

export function registerCodec<T>(codec: Codec<T>): void {
  const existing = codecs.get(codec.name);
  // A later registration with a decoder (the browser half) completes one without.
  if (existing && existing.decode && !codec.decode) return;
  codecs.set(codec.name, codec as Codec);
}

function encodeValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'function') {
      throw new Error(
        'MapConductor: functions cannot be passed in params (they are written on the server). ' +
          'Set callbacks such as onClick from a <script>: getMarkerState(id).onClick = ...',
      );
    }
    return value;
  }
  for (const codec of codecs.values()) {
    if (codec.test(value)) return { [TAG]: codec.name, v: encodeValue(codec.encode(value)) };
  }
  if (Array.isArray(value)) return value.map(encodeValue);
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    const name = (value as { constructor?: { name?: string } }).constructor?.name ?? 'object';
    throw new Error(
      `MapConductor: a ${name} cannot be passed in params. Import it from @mapconductor/js-elements/codec ` +
        '(or the provider entry, such as @mapconductor/js-elements/maplibre/design) so that it can be sent to the browser.',
    );
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (v !== undefined) out[k] = encodeValue(v);
  }
  return out;
}

/** Server: props (or any value) -> attribute value. */
export function encodeParams(params: unknown): string {
  return JSON.stringify(encodeValue(params));
}

function decodeValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(decodeValue);
  const record = value as Record<string, unknown>;
  const tag = record[TAG];
  if (typeof tag === 'string') {
    const codec = codecs.get(tag);
    if (!codec?.decode) throw new Error(`MapConductor: no decoder for "${tag}" (is its package's client script loaded?)`);
    return codec.decode(decodeValue(record.v));
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(record)) out[k] = decodeValue(v);
  return out;
}

/** Browser: attribute value -> params. */
export function decodeParams<T = Record<string, unknown>>(json: string | null): T {
  if (json == null || json === '') return {} as T;
  return decodeValue(JSON.parse(json)) as T;
}

// ------------------------------------------------------------------ classes

const ARGS = Symbol.for('mapconductor.constructorArgs');
const NAME = Symbol.for('mapconductor.className');
const isServer = typeof document === 'undefined';

/**
 * Makes a class constructible on the server (where the page's HTML is written) and sendable to the browser.
 *
 * On the server, `new X(...args)` does not run X (an icon may need a canvas):
 * it returns a record of the class name and arguments. In the browser it
 * constructs X as usual. Either way the codec sends `args` and the browser
 * calls `new X(...args)` -- the same expression the page wrote.
 */
export function sendable<C extends abstract new (...args: any[]) => object>(name: string, ctor: C): C {
  registerCodec<{ [ARGS]: unknown[] }>({
    name,
    test: (v): v is { [ARGS]: unknown[] } =>
      typeof v === 'object' && v !== null && (v as Record<symbol, unknown>)[ARGS] !== undefined &&
      (v as Record<symbol, unknown>)[NAME] === name,
    encode: (v) => v[ARGS],
    decode: isServer
      ? undefined
      : (args) => new (ctor as unknown as new (...a: unknown[]) => object)(...(args as unknown[])) as never,
  });
  return new Proxy(ctor, {
    construct(target, args, newTarget) {
      if (isServer) return { [ARGS]: args, [NAME]: name };
      return Reflect.construct(target, args, newTarget);
    },
  });
}

