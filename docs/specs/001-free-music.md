# 001: Free music and trending songs

Status: Done (2026-12-25). Trending in PH was replaced by `003-current-music.md`.

## Problem

To add music today, a vlogger must first find a song, check that they may use it, and download it to their phone. Many want the songs that are trending in the Philippines, which no free
service may give to other apps.

## Behaviour

- **Music** opens a panel with **Free music**, **Trending in PH** and **From this phone** (what Music did before).
- Free music lists tracks with title, length and mood. Users can search by title, mood or instrument, and filter by mood.
  Tracks over 10 minutes are left out.
- Tapping a track plays a preview. **Use** adds it to the timeline at the playhead, like any other music.
- The track is fetched once and kept with the project, so editing and exporting then work offline.
- Progress is shown while a track is fetched, and it can be cancelled. If it fails, nothing is added and a message says why.
- Offline, the last track list is still shown, with a note that previews and new tracks need a connection.
- **Trending in PH** lists the 25 most played songs, with a button to copy the name. It explains that these songs are added in
  TikTok or Reels when posting, because those apps have the rights. The songs cannot be played or added in DayCut.
- After export, a project that uses free music shows **Copy music credit**, with the text to paste into the video's description.

## Source and licence

[Incompetech](https://incompetech.com/music/royalty-free/) by Kevin MacLeod: about 1,440 tracks, a documented API, no key and
no cost. Tracks are free under Creative Commons Attribution 4.0, including for videos that earn money, **as long as the credit is
shown**. The app must therefore always make the credit easy to add.

Trending songs come from Apple's public [chart feed](https://rss.marketingtools.apple.com/) for the Philippines: names only, no
key. It counts plays on Apple Music, not use in TikTok or Reels.

| Also considered | Why not first |
|---|---|
| ccMixter | No key needed, but licences differ per track, some forbid paid use, and its robots.txt disallows `/api/` |
| Openverse | Many sources, but it blocked a plain request; licences differ per track |
| Jamendo | Needs a registered key; terms for commercial apps must be agreed first |
| Pixabay | No music in its API, as far as we know |

## Out of scope

- Playing or adding chart songs. It needs a paid licence, for example through Feed.fm.
- Markers for cutting to the beat of a song.
- Storing music on the DayCut backend.
- Sound effects.

## Acceptance checks

- [x] Given a connection, when I search "happy" and tap Use, then the track is on the timeline at the playhead.
- [x] Given a track was added, when I go offline, then the project still plays and exports with it.
- [x] Given no connection, when I open Free music, then I see the last list and a clear message, and From this phone still works.
- [x] Given a fetch fails or is cancelled, then nothing is added to the project.
- [x] Given a project with two free tracks, when I export, then Copy music credit gives both titles, the author and the licence.
- [x] Given an older project without music credits, when I open it, then it works as before.

- [x] Given a connection, when I open Trending in PH, then I see the songs and can copy a name.

## Design notes

- New `app/src/services/music.ts` for the track list and fetching, and `MusicDialog.vue`.
- `MediaRef` gets an optional `credit` field. Old projects stay valid, so the format stays `v: 1`.
- The site sends no CORS headers, so the phone app fetches through Capacitor's native HTTP. The browser version needs a dev proxy.
- Tracks are about 5 to 12 MB. They are fetched only on Use, in 1 MB pieces, and there is a note on mobile data.
- The paths in Incompetech's API description answer 404. The app uses `pieces.json`, which their own site uses.
- Rule 1 in `docs/SPEC.md` still holds: nothing the user filmed or recorded is sent anywhere.

## To confirm before release

- Whether Apple's terms allow showing its chart in the app.
- Whether YouTube or TikTok ever flags these tracks, by uploading one test video.
