# Third-party code

## OpenCut classic (MIT)
https://github.com/opencut-app/opencut-classic

These files are based on its design and were rewritten for this app: `app/src/engine/frames.ts` (look-ahead frame cache),
`app/src/engine/exporter.ts` (export pipeline) and the snapping in `app/src/engine/timeline.ts`.

> Copyright 2025-2026 OpenCut
> 
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the “Software”), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
> 
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
> 
> THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Music
Free tracks are by Kevin MacLeod (incompetech.com), licensed under Creative Commons Attribution 4.0,
http://creativecommons.org/licenses/by/4.0/. They are not shipped with the app; it fetches them when a user picks one. Users must
credit them, so the app offers the text after export. NCS and Pixabay open in
the phone's browser, where users download songs themselves under those sites' terms.

## Main libraries

| Library | Used for | Licence |
|---|---|---|
| Mediabunny, @mediabunny/aac-encoder | Reading, decoding, encoding and writing video | MPL-2.0 (fine in closed-source apps; publish any changes you make to Mediabunny's own files) |
| Quasar, Vue, Pinia, Tailwind CSS | Interface | MIT |
| Capacitor and @capacitor-community/media | Android and iPhone shell, gallery | MIT |
| ZXing, zxing-android-embedded | Scanning the update code, in test builds only | Apache-2.0 |
| idb | On-device storage | ISC |
| Figtree, Bricolage Grotesque | Fonts | OFL-1.1 |
| FastAPI, Uvicorn | Backend | MIT, BSD-3-Clause |

## Looked at and not used
- fly-cut: AGPL-3.0. Using its code would oblige you to publish this app's source.
- OpenCut (the new rewrite): not ready; its README points to the classic version for now.
