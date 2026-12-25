# 002: Scan to update

Status: Done (2026-12-25)

## Problem

To try a new build, a tester must leave the app, scan the `npm run qr` code with the camera, find the download in the browser and
open it. Nothing tells them whether the build is newer than the one they have.

## Behaviour

The code `npm run qr` shows works on every phone:

- **Android, normal camera:** downloads the app, as before.
- **Android, scanned inside DayCut:** updates the app, as described below.
- **iPhone or iPad:** opens the browser version of DayCut in Safari, because Apple does not allow installing from a link. It is always
  the newest build, and works while the command is running.

The update section is in Android test builds only.

- **Settings** gets an **App update** section with the installed version, its build date, and a **Scan update code** button.
- The button opens the camera. The user scans the code shown by `npm run qr`.
- The app asks that computer which build it has, then shows one of:
  - **New version available**, with version, build date and size, and an **Update** button.
  - **You have the latest version.**
  - **This build is older than yours**, with no button.
- **Update** downloads the app with progress and a cancel button, then opens Android's own install screen. The user confirms there.
- The first time, Android asks the user to allow DayCut to install apps. The app explains this before opening that setting.
- Projects and clips are kept, because the update installs over the existing app.

Errors, each with a message that says what to do:

| Case | Message is about |
|---|---|
| Camera not allowed | How to allow it |
| Code is not a DayCut update code | Running `npm run qr` and scanning that code |
| Computer does not answer | Same Wi-Fi, and `npm run qr` still running |
| Download fails or is cancelled | Trying again; nothing has changed on the phone |
| Built on another computer (different signing key) | It cannot install over this one. Never suggest uninstalling without warning that it deletes the clips |

## Safety

A QR code can point anywhere, so before the install screen opens the app checks that the downloaded file is DayCut, is signed with
the same key as the installed app, and is newer.

## Out of scope

- Updates in the store version. Google Play forbids apps that update themselves, so the button, the camera permission and the
  install permission must not be in release builds.
- Installing the app on an iPhone. That needs a Mac and an Apple developer account; TestFlight does this job.
- Checking for updates automatically, or without the code.

## Acceptance checks

- [x] Given a newer build is being served, when I scan its code and confirm, then the new version opens with my projects intact.
- [x] Given the same or an older build, then I am told so and cannot install it.
- [x] Given a code that is not from DayCut, then nothing is downloaded.
- [x] Given a file that is another app or signed with another key, then the install screen does not open.
- [x] Given the download is cancelled or fails, then the app works as before.
- [x] Given a release build, then there is no update section, and no camera or install permission in its manifest.
- [ ] Given an iPhone, when I scan the code with its camera, then DayCut opens in Safari and can edit and export. (Needs a person:
  the page opens in Safari's engine on Windows, but that has no video encoder.)

## Design notes

- Test builds get a rising version code, the build time in minutes since 1970, set in `android/app/build.gradle`.
- `app/scripts/qr.mjs` also serves `/daycut.json` with version, build date and size. The code
  holds `/daycut`, which sends each phone to the right place.
- Scanner: ZXing (`zxing-android-embedded`), in debug builds only. The official Capacitor scanner would also put the camera
  permission and large libraries in the store version.
- Safari gives a page the video tools only over https, so `app/scripts/web.mjs` makes its own certificate. Safari warns about it
  once.
- Checking and opening the file needs a small native Android plugin. It and the permissions live in the debug build only.
- The first build with this feature must still be installed the current way.
- To test scanning on an emulator: start it with `-camera-back virtualscene`, put a picture of the code on the wall with
  `adb emu virtualscene-image wall <png>`, and play the `Walk_to_image_room` macro. In the code, use `10.0.2.2` for the computer.
