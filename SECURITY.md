# Security

## Reporting

Please report anything security-relevant privately through GitHub's
[security advisory](https://github.com/Mitsukiiiiii770/Douga-/security/advisories/new)
form rather than a public issue.

This is a small hobby project, not a funded one. There is no bounty and no guaranteed
response time, but reports will be read and acted on.

## What the app does that is worth knowing

**It downloads and runs executables.** yt-dlp, FFmpeg and optionally aria2c and the GIF
component are fetched
at runtime rather than bundled. They are downloaded over HTTPS, and redirects are only
followed to GitHub-owned hosts, so a redirect cannot divert the download elsewhere.
There is no signature verification beyond that — TLS and the host restriction are the
trust anchor. The GIF component is also checked against a SHA-256 published next to it,
which catches corruption but not a compromised release.

**It updates itself by replacing its own source.** When running from source, the updater
downloads a ZIP from this repository and overwrites files that then execute on the next
launch. The same host restriction applies, and archive entries that escape the target
directory are rejected outright rather than skipped.

**It embeds a browser.** The built-in browser runs in its own persistent session,
separate from your normal browser. Cookies obtained there are used for downloads and
are written to a temporary file for yt-dlp, deleted when the job succeeds and on exit.

**It opens a local HTTP server** when extension integration is enabled. It binds to
`127.0.0.1` only, so it is not reachable from the network. Pairing is accepted only from
`chrome-extension://` origins and only after the user approves it in a native dialog;
every other endpoint requires a token.

**The GIF tab shows a page served by a local process.** The GIF component listens on
`127.0.0.1` on a random port while it is in use and rejects requests from other origins.
Files are handed to it over its standard input, not over HTTP, so a web page cannot ask
it to open a path. The page is displayed in an iframe without access to the preload API.

**The renderer is isolated.** `contextIsolation` is on and `nodeIntegration` is off.
`sandbox` is off because the preload needs Node modules; the preload exposes a fixed set
of operations rather than general access, and a test checks that the renderer calls
nothing outside it.

## Out of scope

The app intentionally does not circumvent DRM, paywalls or censorship. Reports asking
for those are feature requests, and declined ones.
