---
title: Torrents
description: Adding magnet links and .torrent files, choosing files, tracking pieces and peers, and sharing back when the download finishes.
---

B Download Manager downloads torrents with its own peer client — there is no
separate torrent program to install. A torrent is added and tracked like any
other download, with its own window.

## Add a torrent

Press <kbd>Ctrl</kbd>+<kbd>N</kbd>, or click the **+** button, and paste a
`magnet:` link or the address of a `.torrent` file. You can also pick a
`.torrent` file from your computer. The app reads the list of files inside the
torrent and shows them before anything starts: untick the ones you do not want
and choose where the rest should go, then start.

A magnet link does not need a tracker file. If its trackers are missing or
unreachable, the app finds peers through the distributed peer table (DHT) and
on your local network (local peer discovery). Peers arrive in plain order, so a
film can play while it is still downloading; every piece is checked against
the torrent's hash when it lands.

## The torrent window

Double-click a torrent to open its window. It has tabs for:

| Tab | What it shows |
| --- | --- |
| Files | The files you chose, and the ones you skipped |
| Peers | Who is sending pieces, and at what speed |
| Pieces | A live map of what is on disk, what is missing and what is arriving |
| Trackers | The trackers in use, and what each one answered |

Progress, speed and peer counts are also on the main row, as they are for an
ordinary download.

## Keep sharing (seeding)

Seeding is **off** by default. Turn it on in **Settings → Torrent** if you want
to keep uploading after the download finishes. You can stop sharing at a share
ratio or after a number of minutes, and cap the upload speed so sharing does
not crowd out your browsing. When a seeding limit is reached, the app asks
before it stops the upload.

The same page has the extra DHT bootstrap nodes, the local peer discovery
switch, and a switch asking your router to open the torrent port (UPnP or
NAT-PMP); the router's answer is shown on the page. Port mapping is off until
you turn it on. The tracker requests use the proxy you set in Settings, while
peer connections go directly.

## Where the settings are

Everything above lives in **Settings → Torrent**. The add dialog accepts a
magnet link, a `.torrent` address or a local `.torrent` file; the rest is
controlled from that settings page and the torrent window.
