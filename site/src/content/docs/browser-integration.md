---
title: Browser integration
description: How the browser extension hands links, pictures, videos and whole pages of files to the app, and what the app's Browser settings control.
---

The browser extension sends links to B Download Manager over a small local
service. Everything stays on your computer: there is no account, no pairing
code and nothing to copy between the two.

The app must be running for the hand-off to work. See
[Getting the app](/installation/#browser-extension) for how to install the
extension on your browser.

## What the extension can send

- **Right-click any link, picture, video or sound** and choose **Download with
  B Download Manager**. The download appears in the app's list.
- **Take over browser downloads.** With the capture switch on, a download you
  start in the browser is offered to the app instead; if the app is not ready
  or refuses it, the browser keeps its own download.
- **A button on supported videos** opens the qualities and captions the page
  offers, so you can start the one you want without leaving the page.
- **Download all links** on a page: the extension lists the files it found,
  with filters for kind and type, and sends the ones you tick in one batch.
- **The toolbar popup** shows the downloads already in the app, with their
  progress and pause/resume controls, and follows the app's appearance.

The extension keeps its own copy of the capture rules for when the app is
closed. A page that offers a protected (DRM) stream is not offered for
capture, and live streams are refused.

## The app's side: Settings → Browser

The **Browser** page shows whether the local service is ready and which port
it is on, and when a link was last received. Below that:

| Setting | What it does |
| --- | --- |
| Take over downloads from the browser | Offer browser downloads to the app |
| Ask before saving | Ask each time before a captured download is saved |
| Take over only these types | Limit capture to certain file extensions; empty means every type |
| Leave these sites to the browser | Never capture downloads from these sites |

The bridge listens only on `127.0.0.1` and answers only the extension; a web
page cannot use it. The extension identifies itself with a header a normal
page cannot send, and requests with an unexpected origin or host are refused.
No native messaging host is registered and no port-forwarding is involved.

For the developer details — the API routes and how the pieces are built — see
[Building from source](/developers/#browser-extensions).
