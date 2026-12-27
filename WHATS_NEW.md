# What's new

<!--
  Plain-language notes for each version of B Download Manager, newest first.
  Before tagging a release, add a new `## x.y.z - date` section above the
  previous one. Write for someone who never reads a changelog: short
  sentences, no developer words, no commit subjects. The app reads the
  section for its own version, and the release page uses the same words.
-->

## 2.3.0 - 28 December 2026

### Torrents

- Only a set number of torrents run at the same time now, and the rest wait in a queue by priority. Choose the number in Settings → BitTorrent.
- While the app checks a torrent's files, the window shows how far it has got, and your torrent limits apply as soon as the app opens.

### Videos

- YouTube videos that ask for a sign-in check download again, and video downloads no longer slow to a stop near the end.

### Feeds and links

- Downloads → RSS auto-download… follows feeds by itself, and a dead link can be replaced with a fresh one for the same file, keeping the bytes already saved.

### Your phone and settings

- Phone remote control is back in Settings → Advanced: open the page on a phone on your own network to add links and control downloads.
- Settings → Advanced can back up and restore your settings, rules, categories and feeds in one file, and Settings → Downloads chooses what happens when every download finishes.

### The window and the site

- The window gains a command palette on Ctrl+K and a live speed graph in the status bar.
- The website has a new look, with a gallery that shows every app theme in place.

## 2.2.1 - 9 December 2026

### A smarter assistant setup

- Settings can copy a short setup prompt for an AI assistant, and the AI permission rows say what each one allows.
- The remove tool follows the same file rule as the rest, and the setup prompt is corrected.

### The browser extension

- The extension settings page is one column, with switches for focus and notices.
- Chrome, Edge, Brave, Firefox and Safari now all carry the same extension version.
- When Chrome reports only the folder for a link, the file name is read from the link itself.

### Downloads

- A stopped video download lets go of its track so it can start again, and a resumed download keeps the bytes it already saved.
- The workspace reopens on the section you left it on.

### The look

- Category and view marks are one flat outline set, the categories rail folds away, and there are more themes to choose from.

## 2.2.0 - 6 December 2026

### Rules that file downloads for you

- Downloads → Smart rules files a new download by type, site or size into the folder, category, queue and speed you chose, and the Add URL window shows the rule first.

### Checking a file

- Right-click a finished download and choose Verify file to compare its fingerprint with the site's, or drop any file on the window to check it.
- SHA-256, SHA-512 and MD5 are all there, past checks are kept, and Settings → Downloads can check every finished file on its own.

### Add a link

- The Add URL window reads the videos, sounds and pictures on a page, and a playlist can join the queue in one go.
- Video downloads keep their original sound, and Cancel now closes a window that is still starting.

### Queue and windows

- A queue panel and a schedule decide what downloads now and when it stops.
- The floating panel keeps a small list on top of other windows.
- The sidebar groups folders like File Explorer, and a new orange appearance joins the rest.

## 2.1.0 — 30 November 2026

### A new build every week

- From now on a new build arrives every week, with the fixes and the small additions people ask for.
- Help → Check for updates finds it, or turn on the startup check in Settings → About.

### Nine toolbar looks

- Nine looks now ship, each drawn from scratch: Default, 3D Style, Classic, Isometric, Blueprint, Pixel, Sticker, Duotone and Neon.
- Pixel is built block by block like an arcade screen, Sticker has a white cut-out rim and Blueprint is its own technical plan.
- The old Outline style is gone, because it was Neon's drawings in a different colour.

### Your own toolbar

- A toolbar you installed can be removed from Settings → Toolbar, and the row asks once before the file goes.
- An example toolbar file ships with the app, and the documentation has a short prompt you can give an AI to draw one.
- The Toolbar page of Settings fits the window now, with no sideways bar under the style list.

## 2.0.1 — 19 November 2026

### Downloads

- Files go to the folder for their type inside your save folder — Videos, Music, Programs, Documents, Compressed and so on — whether they came from the browser or were added by hand.
- The save folder you pick in Options is now used by every window, including Add URL.
- Video downloads stay in the list after a restart, and a stopped video continues from where it stopped.
- The progress window shows every download correctly, even when a video used it just before.
- Open file now works for every file, including names with # or emoji.

## 2.0.0 — 17 November 2026

### Torrents

- A new tab in the torrent window draws the pieces of a download: what is on disk, what is still missing and what is on its way.
- A magnet link with no trackers, or whose trackers cannot be reached, finds its peers through the distributed peer table and downloads anyway.
- Torrents find peers on your own network too, and a new choice asks the router to open the torrent port; it is off by default and the page says what the router answered.
- Torrent trackers now use the proxy you set in Options; peer connections still go directly, and the settings say so.
- The hint shown after the torrent window closes has a "Do not show again" choice.

### Videos

- YouTube videos download straight from the page at the quality you pick there, with captions chosen next to it; the quality window in the app no longer opens by itself.
- The quality window is now opt-in: Settings has a switch for it, off by default.
- A quality in the page's download panel starts with one click.

## 1.3.0 — 17 November 2026

- This release was withdrawn and replaced by 2.0.0.

## 1.2.1 - 16 November 2026

### Torrents

- Magnet links and .torrent files download like any other file, with their progress shown in a torrent window.
- Add a torrent from a link, a file or an address, and pick the files you want before it starts.
- A finished torrent can keep sharing; choose the ratio or the minutes it stops at, and how fast it uploads.

## 1.2.0 - 15 November 2026

### Your words, your language

- The window reads in English, French, German and Arabic; Arabic reads right to left.

### Your queue on your schedule

- Tell the queue which days and hours it runs; it runs and stops by itself, and powers the computer off only when you say so.

### Videos come with captions

- Pick the captions a page offers, or save the sound of a video as MP3, Opus or FLAC.

### Google Drive in one click

- Drive files download as files, documents as PDF or Word, and image boards as a folder of pictures.

### A smarter network

- Names can be looked up through an encrypted resolver or NextDNS, downloads can be held to one network adapter, and every download shows its server and its round trip.

### Host links and your accounts

- Real-Debrid, AllDebrid and Premiumize unlock the links they take.

### Your phone, and your assistant

- A phone on your home network and an AI assistant will help next; both are coming soon.

### Small stuff

- The Add URL window starts downloads straight away; archives unpack after they finish, asking a password when needed; a frozen window is reported on the next start.

## 1.1.1 - 9 November 2026

- Video downloads now finish properly, with picture and sound in one file.
- Stop keeps what was already downloaded; Resume continues from there.
- The browser panel follows your app theme, and Facebook videos show HD and SD choices.

## 1.1.0 — 8 November 2026

### The browser extension adds more

- Videos and audio a page plays on its own now show up in the extension too, not just files you click.
- Grabbed media goes straight to your download list like everything else.

### YouTube downloads that finish

- A YouTube download now keeps trying on its own when the source acts up, and joins picture and sound before it calls itself done.
- Each track keeps the identity it was fetched with, so more videos download instead of failing.

### Files land where they belong

- A download that belongs to a category is saved in that category's own folder.

### A brighter Bloom

- The Bloom theme now comes in a light version, and the Appearance page shows a colour swatch for every theme.

## 1.0.0 — 6 November 2026

### A look that's yours

- Three new themes join the list: Graphite, Bloom and Hive.
- Each theme has its own token file, so switching between them is instant.

### Video in one file

- Choose a YouTube quality and the app saves the finished video with picture and sound already joined.
- No extra tools are needed to download or merge a video.

## 0.3.2 — 4 November 2026

### A quieter look

- The windows lost their heavy borders and the Settings pages were redrawn, so more of your list fits on screen.
- A new dark theme, Ayu Dark, is waiting for you in Appearance.

### Keys you choose

- Every action now has a keyboard shortcut, and you can change any of them in Settings.
- The menus and tooltips show the key that works, so nothing has to be looked up.

### Files where they belong

- A download that is not finished yet stays in the app's own storage; only the finished file lands in your download folder.
- A download that starts on one drive and finishes on another now works.

### Updates

- The installer wears the app's own mark and shows a real progress bar while the new version downloads.

### In the browser

- The video button appears as soon as the pointer is on a player, the panel stays open while you pick a quality, and the browser shows the quality names the page offers.

## 0.3.1 — 2 November 2026

### Find any setting

- The search box at the top of Settings finds any option by name, even when you are on another page.
- Choose a result and the right page opens with the setting pointed out.

### A look that's yours

- Pick Light, Dark, Cyberpunk, Volt or Soft Black, with a small preview of each before you choose.

### A browser that just works

- The browser extension connects to the app on its own, with no code to copy.
- The video download button follows your choice on pages that are already open.
- Start Queue runs downloads in your order, as many at a time as you choose.

### Video downloads

- Choose a picture quality, and the app joins the picture and sound into one finished file.

## 0.2.0 — 31 October 2026

### A toolbar that fits

- Pick one of five toolbar looks, or use a custom style shared as a file.
- Switch between large and small buttons and hide only the ones you never use.
- Move buttons around or add separators; each style remembers its own layout.

### Sharing made simple

- Tell a friend now opens the share window on your computer.
- The website has a new page where you can preview every toolbar style.

### A fresher look

- Category icons have a softer shine that sits well beside the new toolbar.

## 0.1.3 — 30 October 2026

### Your files, your folders

- Choose a save folder for each category, and every new download follows it.
- Turn the video download button in your browser on or off from Settings.
- File icons now match the types you actually download.

### Clearer notes

- Release notes read as plain sentences instead of developer shorthand.
- Removing a download also clears the files it left behind and closes its windows.

## 0.1.2 — 29 October 2026

- File icons now look like pages with a coloured band, just like your desktop.
- The website shows real screenshots of the app.
- You can now get a helpful tip when the app starts, and updates can be checked after the window opens.

## 0.1.0 — 27 October 2026

- The first release: fast downloads with several connections, pause and resume, categories, and a tray icon that keeps things running.
