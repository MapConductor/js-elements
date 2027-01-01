# @mapconductor/js-elements

MapConductor's Custom Elements: `<mc-marker>`, `<mc-circle>`, `<mc-info-bubble>` and the other overlays, the map view elements of the providers, the extension elements (GeoJSON, KML, heatmap, clustering, PMTiles, GeoPackage, vector tiles), the codec of their `params`, and the interpreter of ```` ```mapconductor ```` blocks (js-map-dsl).

Framework-free: a site integration writes the elements into its pages and loads these modules. Shared by astro-sdk and hugo-sdk.

| Entry | |
|---|---|
| `@mapconductor/js-elements` | The overlay elements, and what a page script uses (`getMarkerState`, `getMapView`, …). Importing it defines them. |
| `/codec` | The `params` codec and the values a page builds (`ColorDefaultIcon`, …). Safe on the server. |
| `/constants` | `DSL_SCRIPT_TYPE`. Safe on the server. |
| `/dsl` | `withClient`: the DSL definitions with an integration's own client entry. Imports nothing at run time. |
| `/interpreter` | The interpreter of blocks with vars or events (`startMapScripts`, `getMapScript`, `whenMapScript`). |
| `/maplibre` (`/design`, `/dsl`) | `<mc-maplibre-map-view>` / `-2d`, the `MapLibreDesign` codec, the DSL's map views. |
| `/arcgis`, `/azuremaps`, `/cesium`, `/deckgl`, `/googlemaps`, `/here`, `/leaflet`, `/longdo`, `/mapbox`, `/mapkit`, `/maptiler`, `/openlayers`, `/tomtom` (each with `/design`, `/dsl`) | The other providers' map view elements (`<mc-google-map-view>`, …), their design codecs and DSL map views. `/maptiler` and `/tomtom` leave maplibre-gl's worker URL to the integration (`setWorkerUrl`), as it depends on how the site ships files. |
| `/geojson`, `/kml`, `/heatmap`, `/marker-clustering`, `/pmtiles`, `/geopackage`, `/vectortile` (each with `/dsl`) | The extension elements and their DSL definitions. |

A provider or extension entry imports the core by the package name (`@mapconductor/js-elements`), so a site that bundles each entry apart can leave the core to one shared module.

The package is TypeScript source: the site's bundler compiles it. The js-* libraries it draws with (`@mapconductor/js-sdk-core`, `js-map-dsl`, `js-for-maplibre`, `js-for-googlemaps`, …) and the map libraries are peer dependencies; the providers' and extensions' ones are optional.

## License

Apache-2.0
