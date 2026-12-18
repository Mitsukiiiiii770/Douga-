# Changelog

Notable changes. Dates are release dates; the project is developed continuously, so
anything not yet tagged lives under Unreleased.

## Unreleased — 0.3.0

### Added

- GIF tab: turn a finished download into a GIF, WebP or silent MP4 — pick a range, crop,
  change speed, play in reverse, add text, and cap the file size. The editor is a separate
  component (about 21 MB, Windows x64 only) fetched on first use, verified by SHA-256 and
  updated on its own through the existing update check, so it does not wait for a Douga
  release. A version that fails to start falls back to the previous one
- Bookmarks bar under the address field, toggled from settings or with Ctrl+Shift+B;
  bookmarks reorder by drag in both the bar and the list
- Optional session restore: reopen the previous tabs on the next launch, back at the
  scroll offset and video playback position they were left at (off by default)
- History entries are now removed one at a time; removing every entry for the same page
  is opt-in. "Same page" ignores tracking parameters (utm_*, gclid, Google's sca_esv/ei
  and so on) and the fragment, so the option actually groups real-world URLs — matching
  on the exact string almost never fired. Duplicate-download detection uses the same
  rule
- Fixed the first browser tab being left blank. A webview that is still loading
  about:blank silently drops a destination set on it, so the leftmost restored tab —
  and sometimes the home page on a cold start — never navigated. Destinations are now
  held until the view reports itself ready
- Added a renderer test that drives the real Electron window, because the existing
  checks only read the renderer source and cannot see a call made at the wrong moment
- The window reopens at the size and position it was closed at, and remembers whether
  it was maximised. Saved bounds are clamped back onto a visible display, so unplugging
  a monitor can't leave the window somewhere unreachable
- Hover card on tabs: pointing at an inactive tab shows its title, location and a
  thumbnail of the last time it was visible. Two settings cover the card itself and
  whether a not-yet-loaded tab starts loading while the card is open
- Background tabs load muted instead of not loading at all, so the strip shows real
  titles rather than just a hostname; the sound comes back when the tab is brought
  forward. Three modes are selectable (muted, don't load, load normally)
- New tabs open in the background. Being yanked away mid-read is the most disruptive
  thing a browser can do; the tab just appears in the strip. A setting switches it back,
  and a middle/ctrl-click always stays in the background regardless
- Right-click menus. The in-app browser had none at all, so there was no way to paste
  into a login form, go back, open a link in a new tab, save an image or reach the
  inspector. The menu adapts to what was clicked and also covers the app's own inputs
- Editor tab, wired but not yet filled: the gifmaker loader (download, SHA-256 check,
  version pinning, rollback, iframe host) was generalised so a second external tool can
  be hosted the same way. Opening the tab shows the "not installed yet" notice until the
  editor project publishes a build
- Quick GIF clipping from the queue, alongside the GIF tab: cut a range out of a
  finished download and write it as a GIF without the gifmaker download. Two passes
  (palettegen then paletteuse) so colours come from the actual frames rather than a
  fixed 256-colour table; width, frame rate, palette mode, dithering and loop count are
  settable, with a rough size estimate shown before the run. Output lands beside the
  source video and never overwrites an existing file. Covered by an integration check
  that drives the real ffmpeg and reads the GIF header back
- Configurable cards on the download tab, filling the space that used to be blank.
  Eight kinds (running jobs, recent downloads, frequently visited sites, videos seen
  but not fetched, bookmarks, custom links, a free-text note, save-folder free space);
  the user picks which appear, drags them into order and sets each to half or full
  width. Only the data for visible cards is gathered
- Danmaku overlay for live streams: chat scrolls across the video instead of sitting
  beside it. Off by default; speed, size, lane count and opacity are configurable and
  apply to open pages without a reload. Chat often lives in a separate frame (YouTube),
  so the script is injected into every frame and relays text to the frame holding the
  video
- In-stream ad skipping for the built-in browser. Host filtering cannot help here:
  some sites stream the ad from the same origin as the video, so blocking that origin
  blocks the video too. A page-side check reads the player's own ad marker instead,
  clicks the skip control when one exists, and otherwise seeks the ad to its end —
  but only when the clip is short enough to be an ad, so a misread never fast-forwards
  the real video
- Browser tabs reorder by drag
- In-app release notes: after an update, the app lists only the entries added since
  the last time they were shown, each with what changed and how to use it
- Password manager for the in-app browser — saved with OS-level encryption (DPAPI on
  Windows, Keychain on macOS), filled only on the exact origin they were saved from,
  and never handed to the renderer process
- Duplicate detection — warns when a URL has already been downloaded, with a link to
  the existing file
- Desktop notification when a download or post-processing run finishes
- Bulk input: paste several URLs and queue them all at best quality
- Optional save-folder organisation by site and/or date
- Queue filtering by title or URL
- Download speed limit, honoured by both yt-dlp and aria2c
- Windows installer, built and published from CI on a `v*` tag — no Windows machine
  needed to cut a release
- Self-update for installed builds, alongside the existing source-replacement updater
- Integration test suite that drives the real yt-dlp and FFmpeg against media it
  generates and serves locally
- Static checks (ESLint) and CI running tests on every push
- English README, contributing and security documentation
- Ad and tracker blocking in the built-in browser, including script-opened popups
- Clipboard watching: copy a video URL and the app offers to fetch it
- File downloads from the built-in browser, which previously did nothing
- Bookmarks, history, tabs and keyboard shortcuts in the built-in browser
- 10-second before/after preview for post-processing
- Detection log export in both the app and the extension

### Fixed

- Direct media links were rejected when yt-dlp could not determine the codecs,
  reported as "no playable format found"
- Post-processing crashed on files with embedded thumbnails
- The output path was guessed from tool output and could point at a deleted temp file
- The built-in browser's session was not applied, so logins were not kept and streams
  were not detected
- The extension discarded everything it had collected whenever its service worker
  restarted
- Auto-start and shortcuts broke when the install path contained a space
- New tabs and middle-clicked links opened blank
- Rate-limit errors from GitHub were reported as a bare HTTP code

### Security

- Downloads of executables and of the app's own source now only follow redirects to
  GitHub-owned hosts, and reject plain HTTP
