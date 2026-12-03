# Contributing

Thanks for taking a look. This document covers what you need to know before
sending a change.

## Running things

```bash
cd app
npm install
npm start                  # run the app
npm test                   # unit tests — no dependencies, no network
npm run lint               # static checks
npm run test:integration   # real yt-dlp and FFmpeg, needs both on PATH
```

`npm test` deliberately runs on plain Node with nothing installed: Electron and the
external binaries are replaced at `require` time. That keeps it fast enough to run on
every change.

`npm run test:integration` is the opposite and matters just as much. It generates media
with FFmpeg, serves it over localhost and drives the real pipeline. Several past bugs
were invisible to the unit tests — arguments that looked correct but were not accepted
by the real tools. **If you touch how yt-dlp or FFmpeg are invoked, run it.**

## What a good change looks like

- **Add a test that fails before your fix.** Most bugs here were reported from real
  use, not caught by review. A test that reproduces the report is worth more than the
  fix itself.
- **Comment the why, not the what.** The code says what it does. Comments should say
  why it is that way — what broke, what was tried, what constraint forced the shape.
  Existing comments follow this; please match them.
- **No site-specific branches** unless the generic path genuinely cannot work. The
  whole point of the detection chain is that unknown sites behave like known ones.
  Two exceptions exist today, both documented where they live.
- **Keep refusals intact.** DRM circumvention, paywall bypass and censorship removal
  are out of scope, and changes adding them will not be merged. See the README.

## Reporting a site that does not work

Use **設定 → 検出ログを書き出す** (Settings → Export detection log) and attach the
file. It lists every URL that was seen and, for each one that was not used, the reason.
Cookies and their values are never included and long URLs are truncated.

Without that file a site report is usually not actionable — the failure is almost always
something invisible from the outside, such as a response arriving without a media
content type.

## Style

There is no formatter in CI. Match the file you are editing: two-space indent, single
quotes, semicolons, and `'use strict'` at the top of every module. `npm run lint`
catches the things that actually break at runtime.
