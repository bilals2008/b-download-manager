---
title: Queues and scheduling
description: Starting and stopping the queue, limiting how many downloads run at once, and running the queue only at chosen times.
---

Downloads can run straight away or wait in a queue. The queue buttons at the
top of the window start and stop the whole list, and the tray icon has the same
two commands.

## Start and stop the queue

Use **Start queue** and **Stop queue** from the toolbar or the Download menu.
A stopped queue holds the downloads that have not started; the ones already
running finish as normal. The queue starts the waiting downloads in order, up
to a limit you choose.

**Settings → Downloads → Default number of connections** is how many pieces of
a single file are fetched at once (32 by default). The separate total cap is in
**Settings → Connections**.

## Run it on a schedule

Open **Settings → Downloads** and turn on the schedule to give the queue a set
of days and a from/to time. While the window is open, the queue starts and stops
itself at those times. An app that opens in the middle of a window starts the
queue straight away, and the status bar says when it will next run.

The window has an end action for when the scheduled window closes:

| Action | What happens |
| --- | --- |
| Keep running | Downloads carry on |
| Pause the queue | The queue stops, keeping what has arrived |
| Turn the computer off | Power off, after a separate confirmation and only when every download is saved |

The computer is never powered off in the middle of a download. Turning it off
is its own switch and needs its own confirmation; a download still running
when the window closes is refused rather than forced.

## Speed limits

To slow everything down, open **Settings → Connections**, turn on **Limit the
speed of all downloads** and enter a cap in KB/s or MB/s. The cap is shared
across every open connection. For one file, open the download and use its
**Speed limiter** tab to set a limit for that download alone.

Named queues with priorities and start times are not built. The schedule above
and the single ordered queue are what ship today.
