---
title: Debrid hosts
description: Connecting a Real-Debrid, AllDebrid or Premiumize account so supported host links download at the account's speed.
---

Some file hosts only give free users a slow download or a wait. A debrid
account unlocks the links it supports and serves them at your account's speed.
B Download Manager can use **Real-Debrid**, **AllDebrid** and **Premiumize**.

This feature is experimental. If a service is unavailable, the app says so
plainly and fetches the link the normal way instead.

## Connect an account

Open **Settings → Debrid**. For each service:

1. Get your API key from the service's own "where the key is" page — the link
   is on the settings row.
2. Paste the key into the field and choose **Sign in**.
3. The row then shows the account name and how much paid time is left.

Use **Check account** to test it, or **Sign out** to disconnect. The key is
kept in your computer's credential store: it is not written to the settings
file, the download list or the log.

## Unlock links

With an account connected, a supported host link is unlocked before the
download starts. There are two ways to ask for this:

- In the add dialog, turn on the **unlock this link** switch for that one link.
- In **Settings → Debrid**, turn on **Unlock matching host links without
  asking** to do it for every matching link.

An unlocked link is fetched at the speed your account allows, and the link the
service generates is never saved into the download list or written to a log.
The services apply their own rate limits, and the app respects them. Links
that need an account you have not connected are left as they are.

Only the three services named above are supported. Other debrid providers are
not wired in.
