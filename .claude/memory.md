# Project memory

## Decisions

- **Media never leaves the phone.** The backend stores only edit plans, settings and presets, and rejects bodies over 1 MB.
- **The backend is not part of the app build.** It is deployed separately. The one shared file is `backend/app/catalog.json`,
  which is bundled as the offline default for filters and export sizes, so moving it breaks the app build.
- **No accounts.** Each install gets its own device token, so projects do not follow the user to a new phone.
- **`npm run qr` is for Android only.** iPhones cannot install an app from a link without Apple signing.

## Gotchas

- Quasar needs Node 22.22+ and the Capacitor CLI needs 24+. On older versions `npm install` fails in its postinstall step.
- The Android build needs Java 21. `npm run qr` falls back to the one in Android Studio when `JAVA_HOME` is older.
- On Windows the Python tools are in `backend\.venv\Scripts`, not `.venv/bin`.
- The app's default server on Android is `10.0.2.2`, which works only in the emulator. On a real phone, set the address in Settings.
- Plain http works only in debug builds. Release builds need https and a real `DEFAULT_SERVER` in `app/src/services/api.ts`.
- Debug builds are signed with the computer's own debug key. An APK from another computer will not install over the existing
  app, and uninstalling deletes the clips stored in it.
