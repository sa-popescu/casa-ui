# Third-party notices

Casa UI is licensed under the GNU General Public License, version 3 (see
[LICENSE](LICENSE)). Where the code came from, and who holds the copyright on
it, is in [NOTICE.md](NOTICE.md).

The frontend Casa UI installs into Home Assistant is a build that bundles the
open source components below. Each keeps its own licence, and every licence
here is compatible with the GPL, version 3. The full licence texts ship with
each package: `node_modules/<package>/LICENSE` after `npm ci`, or the
package's page on npm.

This list was made from `package-lock.json` for release 1.0.0. It covers the
packages that reach the browser, not the tools that only build or test Casa UI.

## Fonts and icons

| Component | Licence | Notes |
| --- | --- | --- |
| Geist (Vercel) | SIL Open Font License 1.1 | Copyright 2024 The Geist Project Authors. Bundled from `src/assets/fonts/geist/`, which carries the licence text in `OFL.txt` |
| Material Design Icons, `@mdi/js` | Pictogrammers Free License (icons under Apache-2.0) | Pictogrammers, https://pictogrammers.com |
| Lucide, `lucide-react` | ISC | Portions copyright Cole Bemis 2013-2023 as part of Feather (MIT), the rest copyright Lucide Contributors |
| Casa UI icon, `brand/icon.svg` | GPL-3.0 | Made for Casa UI |

## Libraries in the frontend build

| Licence | Packages |
| --- | --- |
| MIT | react, react-dom, scheduler, react-router, cookie-es, framer-motion, motion-dom, motion-utils, recharts, victory-vendor (MIT and ISC), @reduxjs/toolkit, redux, redux-thunk, react-redux, reselect, immer, es-toolkit, eventemitter3, decimal.js-light, tiny-invariant, use-sync-external-store, @standard-schema/spec, @standard-schema/utils, @headlessui/react, @floating-ui/core, @floating-ui/dom, @floating-ui/react, @floating-ui/react-dom, @floating-ui/utils, @tanstack/react-virtual, @tanstack/virtual-core, aria-hidden, tabbable, clsx, tailwind-merge, Tailwind CSS (its base styles end up in the stylesheet), @vis.gl/react-maplibre, @maplibre/vt-pbf, @mapbox/jsonlint-lines-primitives, bidi-js, gl-matrix, murmurhash-js, protocol-buffers-schema, resolve-protobuf-schema, minimist, require-from-string, json-stringify-pretty-compact, bytewise, bytewise-core, typewise, typewise-core, sort-asc, sort-desc, sort-object, set-value, get-value, union-value, split-string, extend-shallow, is-extendable, is-plain-object, isobject, arr-union, assign-symbols |
| ISC | lucide-react, d3-array, d3-color, d3-format, d3-interpolate, d3-path, d3-scale, d3-shape, d3-time, d3-time-format, d3-timer, internmap, earcut, kdbush, potpack, quickselect, tinyqueue, @mapbox/point-geometry, @maplibre/geojson-vt, @maplibre/maplibre-gl-style-spec |
| BSD-3-Clause | maplibre-gl (copyright MapLibre contributors; copied whole into `assets/vendor/maplibre/`), pbf, @mapbox/vector-tile, d3-ease, rw |
| BSD-2-Clause | @mapbox/tiny-sdf, @mapbox/unitbezier |
| MIT or Apache-2.0 | @maplibre/mlt |
| Apache-2.0 | home-assistant-js-websocket (Home Assistant), shaka-player (Google), react-aria, react-stately, @react-aria/focus, @react-aria/interactions, @react-types/shared, @internationalized/date, @internationalized/number, @internationalized/string, @swc/helpers |
| 0BSD | tslib |

None of the Apache-2.0 packages above ships a NOTICE file of its own.

## Images

| File | Origin |
| --- | --- |
| `src/assets/irrigation-smart-hero.jpg` | Part of the original work named in NOTICE.md, distributed under its GPL-3.0 licence |

## Loaded at run time, not shipped

Casa UI uses these when they are present in your Home Assistant, but does not
include them. Their own licences and terms apply.

- the WebRTC Camera integration's player (`/webrtc/webrtc-camera.js`), for the optional baby monitor;
- Music Assistant, through its Home Assistant integration, for radio and the music library;
- station logos from the Radio Browser directory (https://www.radio-browser.info), fetched by the integration;
- the add-on behind the optional TV page, and the channels it serves.
