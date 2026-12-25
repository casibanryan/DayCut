# Project memory

## Decisions

- **Media never leaves the phone.** The backend stores only edit plans, settings and presets, and rejects bodies over 1 MB.
- **The backend is not part of the app build.** It is deployed separately. The one shared file is `backend/app/catalog.json`,
  which is bundled as the offline default for filters and export sizes, so moving it breaks the app build.
- **No accounts.** Each install gets its own device token, so projects do not follow the user to a new phone.
- **`npm run qr` shows one code for every phone.** Android installs the app. iPhones cannot install from a link without Apple
  signing, so they open the browser version over https.
- **The update scanner is in debug builds only** (`src/debug`). Google Play forbids self-updating apps and the install permission.

- **No famous songs inside the app.** No free service licenses them to other apps, and unofficial TikTok sound APIs could get users
  muted and the app removed. The user ruled out paid music services on 2026-12-25. Instead, NCS and Pixabay open in the browser.
- **Music sites open in the phone's browser, not in an iframe or web view.** They refuse iframes, and Pixabay checks for bots in a
  web view.

## Gotchas

- Android's file picker starts in Recent, which leaves out just-downloaded songs. Use our `AudioPicker` plugin for sound.
- Maestro's `launchApp` grants every permission. To test a refusal, set `permissions: {camera: deny}`.
- `Medium_Phone_API_35` uses the computer's real webcam as its camera. Start it with `-camera-back virtualscene` instead.
- New outside media hosts must be added to the security policy in `app/index.html`, or they fail without a visible error.
- The Android emulator exports WebM, because its WebView has no H.264 encoder. MP4 export can only be checked on a real phone.
- End-to-end flows wipe the app's data. They run on an emulator only, and in airplane mode so test projects stay out of the
  local backend.
- Seen once, 2026-12-25: a picked video was opened but no clip appeared. Not reproduced since. If it returns, look at the
  `import` screenshot in `app/e2e-out`.
- Quasar needs Node 22.22+ and the Capacitor CLI needs 24+. On older versions `npm install` fails in its postinstall step.
- The Android build needs Java 21. `npm run qr` falls back to the one in Android Studio when `JAVA_HOME` is older.
- On Windows the Python tools are in `backend\.venv\Scripts`, not `.venv/bin`.
- The app's default server on Android is `10.0.2.2`, which works only in the emulator. On a real phone, set the address in Settings.
- Plain http works only in debug builds. Release builds need https and a real `DEFAULT_SERVER` in `app/src/services/api.ts`.
- Debug builds are signed with the computer's own debug key. An APK from another computer will not install over the existing
  app, and uninstalling deletes the clips stored in it.
