# 003: Free music from other sites

Status: Done (2026-12-25)

## Problem

Trending in PH only copies a name, and the same song is not in the free library. The free library also sounds dated. Vloggers want
free, current music they can add without leaving DayCut for long. A paid music service was ruled out by the user on 2026-12-25.

## Behaviour

- **Trending in PH** is removed, with Apple's chart feed.
- **Music** offers **Find music online**, **Free library** (Incompetech, as today) and **From this phone**.
- **Find music online** lists free music sites with one line on each: what it has, and whether it needs a credit.
- Tapping a site opens it over DayCut, in the phone's own browser. **Find music online** is what **Music** opens on. The user searches, listens and taps the site's Download button.
- Back in DayCut, **Add downloaded song** opens the file picker, on Android in the Download folder, and the song lands at the playhead.
- For a site that needs a credit, DayCut asks for it before adding the song. It starts with the file's name, and the user can paste
  the text from the site's own **Copy credit** button. **Copy music credit** after export gives it back, with the tags NCS wants on
  TikTok, Reels and Shorts.
- **From this phone** also starts in the Download folder on Android.
- Offline, the sites cannot be opened and a message says so. Everything else works.

## Sites

Checked 2026-12-25.

| Site | Music | Credit | Account | Notes |
|---|---|---|---|---|
| [NCS](https://ncs.io/usage-policy) | Current electronic and pop, well known to creators | Required | Not needed | Free for independent creators, including videos that earn money. Paid brand ads need a licence |
| [Pixabay Music](https://pixabay.com/service/license-summary/) | Large, mixed styles | Not required | Not confirmed | Free for commercial use |

Not listed: Mixkit (its terms forbid framing and we could not read its music licence), Free Music Archive (many tracks may not be
used in videos), Uppbeat, Chosic and Bensound (we could not read their terms).

Neither site can promise that YouTube or TikTok never flags a song.

## Why not an iframe

- Pixabay, NCS, Mixkit, Bensound and Free Music Archive refuse to be shown in one.
- An app cannot read a file downloaded inside another site's iframe.
- In a browser view inside the app, NCS opened, but Pixabay showed a check for bots. The phone's own browser avoids that.

## Out of scope

- Famous chart songs. No free and legal source gives them to other apps; users add those in TikTok or Reels when posting.
- Unofficial TikTok, YouTube or Spotify downloaders. They break those services' terms, and users' videos could be muted or removed.
- Catching the download automatically, so the file picker is not needed. Possible later for NCS, after asking them.

## Acceptance checks

- [x] Given a connection, when I open a site, download a song and come back, then I can add it in two taps.
- [x] Given the song was added, when I go offline, then the project still plays and exports with it.
- [x] Given a song from NCS, when I export, then Copy music credit gives the text I pasted, or the file's name and NCS.
- [x] Given I come back without downloading, then nothing has changed.
- [x] Given no connection, then I get a clear message, and the other two choices still work.
- [x] Given a project with an Incompetech track, then it plays, exports and shows its credit as before.

## Design notes

- `@capacitor/browser`, the official plugin, opens Chrome Custom Tabs on Android and Safari on iPhone.
- Android's normal picker starts in Recent, which does not show songs that were just downloaded. `AudioPickerPlugin.java` opens the
  Download folder instead. It needs no permission.
- A pasted credit is stored in `MediaRef.credit` with an empty title. The project format stays `v: 1`.
- Android needs the network-state permission, which it grants without asking, or the app cannot tell that it is offline.
- The site list lives in the app. A site that changes its terms needs an app update.

## To confirm on real phones

- iPhone: that a song downloaded in the in-app Safari view can be picked from Files.
- Uploading one test video with an NCS song, to see whether YouTube or TikTok flags it.
- Pixabay: that its security check lets a person through. An emulator got the check in Chrome, and we did not click past it.
