# Douga

*English · [日本語](README.ja.md)*

A desktop app that finds the video playing on a page and downloads it, built on
[yt-dlp](https://github.com/yt-dlp/yt-dlp) and [FFmpeg](https://ffmpeg.org/).
A Chrome extension is included, but it is optional — the app has its own browser.

> **Status:** usable, actively developed, Windows-first. Built and tested by a very
> small number of people. Expect rough edges.

## Why another downloader

Most tools keep a list of supported sites, and stop working the moment you visit one
that is not on it. **Douga keeps no such list.** Every site goes through the same
chain, and the first step that succeeds wins:

1. Hand the page URL to yt-dlp — this covers the many sites it already knows
2. Try the HLS / DASH manifests seen on the page — this covers sites it does not
3. Try direct media links, largest first
4. Fall back to links demoted as ads or tracking, if nothing else is left

If step 1 fails, the app moves on by itself. "Parsed fine but zero formats" counts as
a failure too, so a DRM-protected page does not stop the chain. When a later step is
used, the app shows which URL it fell back to; when every step fails, it shows what it
tried and why each attempt failed.

Only two site-specific behaviours exist, both for things the generic path cannot solve:
trimming a playlist URL down to the single video, and finding the real post URL on sites
that play video inline in a timeline.

## Features

- **Finds streams without a site list** — HLS, DASH and direct files, via network
  observation rather than page scraping
- **Built-in browser** with tabs, a bookmarks bar, history, optional session restore,
  keyboard shortcuts, an ad blocker and a password manager, so sites needing a login or an age check work
  without an external browser. Saved logins are encrypted by the OS (DPAPI on
  Windows, Keychain on macOS), are offered back only on the exact origin they came
  from, and are never downgraded from HTTPS to HTTP
- **Quality first** — no silent downgrades: HDR and high frame rates are honoured,
  audio is never re-encoded, and the container falls back to MKV only when MP4 cannot
  hold the codecs
- **Optional post-processing** — compression-artifact removal and upscaling via FFmpeg,
  plus Real-ESRGAN if you install it. A **10-second preview** lets you judge the result
  before committing to a multi-hour encode
- **GIF maker** — turn a finished download into a GIF, WebP or silent MP4: range, crop,
  speed, reverse, text and a file-size cap (Windows x64; fetched on first use)
- **Faster downloads** with aria2c when it is present
- **Resumable queue** that survives a restart, with filtering, bulk URL input,
  duplicate warnings and optional per-site or per-date folders
- **Clipboard watch** — copy a video URL anywhere and the app offers to fetch it
- **Self-updating** — it pulls new source from this repository on launch
- **Detection log** — when a site fails, export exactly what was seen and why each URL
  was rejected

## What it does not do

- **No DRM circumvention.** Widevine, PlayReady and FairPlay content is out of scope.
  Breaking technical protection measures is unlawful in many jurisdictions, including
  under the DMCA in the US and the Copyright Act in Japan, and no such capability will
  be added.
- **No paywall bypass.** The app can use cookies from a session *you* are signed in to;
  it will not obtain access you do not have.
- **No mosaic or censorship removal.** Mosaics destroy information rather than hide it,
  so there is nothing to restore; tools that claim otherwise generate new imagery.

## Responsible use

This is a general-purpose downloader. You are responsible for respecting the terms of
service of the sites you use it on, and the copyright law where you live. In Japan in
particular, knowingly downloading infringing copies can itself be unlawful.

## Requirements

- **Windows 10 or 11** (the app runs on macOS and Linux, but the launcher, the
  installer and the auto-start option are Windows-only)
- **[Node.js](https://nodejs.org/) LTS** — only when running from source
- yt-dlp and FFmpeg — **installed from inside the app**, no manual setup

## Getting started

### Installer

Grab the latest `.exe` from [Releases](https://github.com/Mitsukiiiiii770/Douga-/releases)
and run it. Nothing else is needed. The build is unsigned, so Windows SmartScreen will
warn on first run — choose **More info** → **Run anyway**.

The app updates itself from Releases: **設定 → 更新を確認**, then restart when prompted.

### From source

1. Download this repository (green **Code** button → **Download ZIP**) and extract it
2. Run `Douga起動.bat`. The first launch fetches dependencies and takes a few minutes
3. Open **設定 (Settings)** and press **自動インストール (Auto-install)** for both
   **yt-dlp** and **FFmpeg**. Optionally install **aria2c** for faster downloads
4. In the same tab, press **デスクトップにショートカットを作る** to get a shortcut that
   launches without a console window

### Downloading

The quickest path depends on the site:

| Situation | What to do |
| --- | --- |
| yt-dlp already supports the site | Paste the URL in the **ダウンロード** tab, press 解析 |
| The site needs a login or an age check | Open it in the **ブラウザ** tab, sign in once, then play |
| The stream only appears during playback | Same — the app captures it and continues automatically |

Cookies from the built-in browser are reused for later downloads, so each site needs
signing in only once.

### When a site does not work

Open **設定 → 検出ログを書き出す (Export detection log)**. It records every URL that was
observed, whether it was used, and if not, why — too small, not a media response, a
segment rather than a manifest, and so on. Cookies and their values are never included,
and long URLs are truncated. That file is usually enough to tell what needs fixing.

## How it works

```
┌─────────────────────┐   POST /capture    ┌──────────────────────┐
│  Chrome extension   │ ─────────────────▶ │  Douga desktop app   │
│  (optional)         │  127.0.0.1:47615   │  yt-dlp + FFmpeg     │
│  observes requests  │ ◀───────────────── │  parse / convert     │
└─────────────────────┘   formats, progress└──────────────────────┘
          │                                           ▲
          └───────────── same detection rules ────────┘
                         (app/src/shared/detect.js)
```

The desktop app embeds a Chromium browser of its own, so it can watch network requests,
hold cookies and read page metadata without the extension. The extension exists for
people who would rather stay in their normal browser; both paths feed the same engine.

The local bridge listens on `127.0.0.1` only, accepts pairing requests exclusively from
`chrome-extension://` origins, requires the user to approve each extension in a native
dialog, and demands a token on every other endpoint.

## Development

```bash
cd app
npm install
npm start          # run the app
npm test           # 916 unit tests, no dependencies required
npm run lint       # static checks
npm run test:integration   # real yt-dlp and FFmpeg, needs both installed
npm run dist       # build the Windows installer
```

Pushing a `v*` tag builds and publishes the installer from CI, so releases do not
require a Windows machine:

```bash
git tag v0.2.0 && git push origin v0.2.0
```

Unit tests replace Electron and the external binaries, so they run on plain Node with
no network. The integration suite is the opposite: it generates media with FFmpeg,
serves it over localhost and drives the real pipeline end to end. It exists because
several past bugs were invisible to the unit tests — arguments that looked right but
were not accepted by the real tools.

## Third-party tools

Downloaded at runtime rather than bundled, so their licences apply to those downloads
rather than to this repository:

| Tool | Licence | Role |
| --- | --- | --- |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Unlicense | Site parsing and downloading |
| [FFmpeg](https://ffmpeg.org/) | GPL / LGPL | Muxing, conversion, post-processing |
| [aria2](https://aria2.github.io/) | GPL-2.0 | Optional parallel downloading |
| [gifmaker](https://github.com/Mitsukiiiiii770/Douga-/tree/gifmaker) | Bundles Python, FastAPI, Pillow and others under their own licences | GIF tab |
| [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN) | BSD-3-Clause | Optional upscaling |

## Contributing

Bug reports and patches are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). If a site
does not work, the **detection log** the app can export is what makes the report
actionable.

Security issues: please report them privately, as described in
[SECURITY.md](SECURITY.md).

## Licence

MIT — see [LICENSE](LICENSE).
