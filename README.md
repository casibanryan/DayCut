# DayCut

A phone video editor for daily vlogs. Android and iPhone from one codebase.

- `app/`: Quasar, Vue 3, TypeScript, Tailwind CSS, Capacitor
- `backend/`: Python (FastAPI) with SQLite

Videos and photos stay on the phone, and editing and export run there too. The backend stores only projects (the list of
cuts), settings and presets. Without a server the app still works and backs up when it can connect again.

## Run it

Needs Node 24+ and Python 3.11+.

```bash
# Backend
cd backend
python -m venv .venv
.venv/bin/pip install -r requirements-dev.txt        # Windows: .venv\Scripts\pip
.venv/bin/uvicorn app.main:create_app --factory --host 0.0.0.0 --port 8000

# App in the browser, in a second terminal
cd app
npm install
npm run dev                                          # http://localhost:9000
```

On Windows (PowerShell) the backend commands are:

```powershell
cd backend
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt
.venv\Scripts\python -m uvicorn app.main:create_app --factory --host 0.0.0.0 --port 8000
```

Tests: `.venv/bin/python -m pytest` in `backend`, `npm test` and `npm run typecheck` in `app`.

End-to-end test on an Android emulator: install [Maestro](https://docs.maestro.dev/get-started/installing-maestro) in
`~/.maestro`, start an emulator from Android Studio, then run this in `app`. It cuts and exports a sample video
and tries the free music library, which needs internet.

```bash
npm run e2e -- --build                               # leave out --build if the app has not changed
```

## Android

Needs Android Studio. Minimum Android 10. Exports go to Movies/DayCut.

To try DayCut on any phone, run this in `app` and scan the QR code. The phone must be on the same Wi-Fi.
Android installs the app; an iPhone opens the browser version in Safari (accept the certificate warning once).

```bash
npm run qr                                           # builds the test app, then shows the code
npm run qr -- --no-build                             # shows the code for the last build
```

To update an installed app, scan the code inside DayCut: Settings, **Scan update code**.

The app does not contain the backend. See "Connect a phone to the backend" below.

To build by hand (needs Java 21):

```bash
cd app && npm install
npx quasar build -m capacitor -T android --skip-pkg
cd src-capacitor/android && ./gradlew assembleDebug  # app/build/outputs/apk/debug/app-debug.apk
```

Live reload on a phone: `npx quasar dev -m capacitor -T android`.

## iPhone

Without a Mac, use the QR code above to open the browser version. The real app needs a Mac with Xcode. Minimum iOS 16.4.

```bash
cd app && npm install
npx quasar build -m capacitor -T ios --skip-pkg
cd src-capacitor && npx cap open ios                 # choose your team under Signing, then Run
```

## Connect a phone to the backend

In the app open Settings and enter your computer's address, for example `http://192.168.1.20:8000`. Plain http works only in
Android test builds and on a local network. For release, host the backend behind https and set `DEFAULT_SERVER` in
`app/src/services/api.ts`.

| Variable | Default | Meaning |
|---|---|---|
| `DAYCUT_DB` | `data/daycut.db` | SQLite file |
| `DAYCUT_ORIGINS` | `*` | Allowed web origins, comma separated |

Change filters and export sizes in the `catalog` table; phones pick them up at the next start. For example:
`UPDATE catalog SET enabled = 0 WHERE kind = 'exports' AND id = '2160';`

## Getting upstream fixes

The video work (formats, decoding, encoding, sync) is done by Mediabunny, a normal dependency:

```bash
cd app && npm update mediabunny @mediabunny/aac-encoder && npm test
```

Code adapted from OpenCut classic does not update by itself. See `THIRD_PARTY.md`.

## Where things are

What the app does: `docs/SPEC.md`. How changes are planned: `.claude/CLAUDE.md`.

| Path | What |
|---|---|
| `app/src/engine/timeline.ts` | Cutting, trimming, ordering, snapping |
| `app/src/engine/renderer.ts`, `color.ts` | Drawing a frame: crop, filters, text, transitions |
| `app/src/engine/mixer.ts` | Sound |
| `app/src/engine/player.ts`, `exporter.ts` | Preview and export |
| `app/src/services/` | Storage, sync, gallery |
| `app/src/stores/editor.ts` | Editor state and undo |
| `backend/app/main.py`, `db.py` | API and SQLite |

## Known limits

- One phone, one set of projects. There are no accounts, so projects do not move to a new phone.
- Speeding a clip up raises its pitch.
- A transition fades from the last frame of the previous clip, which holds still during it.
- Export runs only while the app is open on screen.
