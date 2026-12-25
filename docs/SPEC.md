# DayCut specification

What the app does today. Update this file whenever behaviour changes. New features start as a spec in `docs/specs/`.

## Purpose

Lets a daily vlogger cut, style and export a video entirely on their phone, with or without a connection.

- Platforms: Android 10+ and iOS 16.4+. The browser version is for development and for trying
  DayCut on an iPhone without a Mac.

## Rules that must hold

1. Video, photo and audio files never leave the phone. Fetching free music sends nothing about the user.
2. Editing and exporting work without a server.
3. Every edit is saved on the phone first and synced afterwards.
4. An older edit never overwrites a newer one on the server.
5. One device can never read another device's projects.

## Features

### Projects

- Create, open, rename, duplicate and delete. The list shows the most recently changed first.
- A new project is named after the current day and uses the shape chosen in Settings.
- Edits can be undone and redone while the editor is open.
- Clips no remaining project uses are removed from storage when a project is deleted.

### Clips

- One main track where clips sit back to back. Videos and photos can be mixed.
- Split, trim, reorder, change speed and volume, crop, rotate, flip, zoom and position.
- The shortest clip is 0.1 s. A photo starts at 3 s and can last up to 60 s.
- Transitions: dissolve, through black, flash white, slide, zoom. Never longer than half of either clip.

### Look

- Filter presets with adjustable strength, plus brightness, contrast, saturation, warmth and fade.
- Shapes: 9:16, 16:9, 1:1, 4:5, 3:4, 4:3, or the same as the first clip. The background is a blur or a colour.

### Text

- Styles: shadow, outline, box. Animations: none, fade, pop, rise.
- Text stays on the same moment of its clip when clips move or change length.

### Sound

- Music from the free library or the phone, and voice-over, on their own track, with trim, split, volume and fades. Sound stops where the video ends.
- Music is added at the playhead, or at the beginning when the playhead is at the end of the video.

- Free library: Incompetech tracks up to 10 minutes, with search, mood filter and preview. A track is fetched once, then works
  offline.
- Find music online: opens NCS or Pixabay in the phone's browser. The user downloads a song there and adds it back in DayCut. NCS
  songs need a credit, which DayCut asks for when the song is added.

### Export

- Presets: 720p, 1080p and 4K. The defaults are 1080p at 30 fps.
- MP4 (H.264 and AAC) where the phone supports it, otherwise WebM (VP9 and Opus).
- Saves to the gallery (Movies/DayCut on Android) or opens the share sheet.
- When the video contains free music, the credit it requires can be copied.

### Settings

- Default shape, backup server address with a connection check, and space used.
- App update, in Android test builds only: scan the code from `npm run qr` to install a newer build. Only a newer DayCut signed with
  the same key is accepted, and projects are kept.

## Data

- **On the phone (IndexedDB):** projects, media files, settings, device token.
- **On the server (SQLite):** devices, projects, settings, and the catalog of filters and export sizes.
- **Project format:** `ProjectDoc` in `app/src/engine/types.ts`, currently `v: 1`. A change that old projects cannot be read with
  needs a new version and a migration.

## Backend

A separate service, not included in the app build. The app bundles only a copy of `backend/app/catalog.json` for offline use.

- A device registers once and then sends its token. The server stores only a hash of it.
- Limits: 1 MB per request and 1,000 projects per device.
- Sync runs about 3 s after an edit: send local changes, then fetch projects the phone does not have.
- If the server no longer knows the device, the app registers again and sends everything.
- Filters and export sizes can be changed in the `catalog` table without an app release.

## Known limits

- No accounts, so projects do not move to a new phone.
- Speeding a clip up raises its pitch.
- During a transition, the previous clip holds on its last frame.
- Export runs only while the app is open on screen.

## Not specified yet

- Store release: signing, hosted https backend, versioning.
- Restoring media on a new phone.
