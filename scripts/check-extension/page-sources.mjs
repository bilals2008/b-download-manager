// content/page-sources.js: Facebook and YouTube sources, and segment capture.

import assert from "node:assert/strict";
import vm from "node:vm";
import { read } from "./common.mjs";

const facebookScript = {
  textContent: JSON.stringify({
    playable_url: "https://video.example.fbcdn.net/sd.mp4?efg=1&amp;x=1",
    playable_url_quality_hd: "https://video.example.fbcdn.net/hd.mp4?efg=2",
    browser_native_hd_url: "https://video.example.fbcdn.net/hd.mp4?efg=2",
  }),
};
const facebookContext = vm.createContext({
  URL,
  console,
  document: {
    title: "A Facebook video",
    scripts: [facebookScript],
    querySelectorAll: () => [],
  },
  location: {
    href: "https://www.facebook.com/watch/?v=1",
    hostname: "www.facebook.com",
  },
});
vm.runInContext(read("lib/manifest.js"), facebookContext, { filename: "manifest.js" });
vm.runInContext(read("lib/media.js"), facebookContext, { filename: "media.js" });
vm.runInContext(read("content/page-media.js"), facebookContext, { filename: "page-media.js" });
vm.runInContext(read("content/page-sources.js"), facebookContext, { filename: "page-sources.js" });

const facebookSources = facebookContext.bdmPageSources();
assert.equal(facebookSources.length, 2, "the HD and SD progressive files are read");
assert.deepEqual(
  Array.from(facebookSources, (source) => source.label),
  ["HD", "Video"],
);
assert.ok(
  facebookSources.every((source) => source.fullFile),
  "a progressive Facebook address is a complete file",
);
assert.equal(
  facebookContext.bdmPageSourceLabel("https://video.example.fbcdn.net/hd.mp4?efg=2"),
  "HD",
);
assert.equal(
  facebookContext.bdmPageSourceIsFullFile(
    "https://video.example.fbcdn.net/sd.mp4?efg=1&x=1",
  ),
  true,
  "an HTML-escaped ampersand is read as an address",
);
assert.equal(facebookContext.bdmPageSourceName(facebookSources[0].url), "A Facebook video");

const youtubeResponse = {
  streamingData: {
    formats: [
      {
        itag: 18,
        height: 360,
        mimeType: "video/mp4",
        url: "https://rr.example.googlevideo.com/videoplayback?itag=18",
      },
    ],
    adaptiveFormats: [
      {
        itag: 137,
        height: 1080,
        mimeType: "video/mp4",
        url: "https://rr.example.googlevideo.com/videoplayback?itag=137",
      },
      {
        itag: 140,
        mimeType: "audio/mp4",
        url: "https://rr.example.googlevideo.com/videoplayback?itag=140",
      },
    ],
  },
};
const youtubeContext = vm.createContext({
  URL,
  console,
  document: {
    title: "A Test Video - YouTube",
    scripts: [
      { textContent: `var ytInitialPlayerResponse = ${JSON.stringify(youtubeResponse)};` },
    ],
    querySelectorAll: () => [],
  },
  location: {
    href: "https://www.youtube.com/watch?v=abc",
    hostname: "www.youtube.com",
  },
});
vm.runInContext(read("lib/manifest.js"), youtubeContext, { filename: "manifest.js" });
vm.runInContext(read("lib/media.js"), youtubeContext, { filename: "media.js" });
vm.runInContext(read("content/page-media.js"), youtubeContext, { filename: "page-media.js" });
vm.runInContext(read("content/page-sources.js"), youtubeContext, { filename: "page-sources.js" });

const youtubeSources = youtubeContext.bdmPageSources();
assert.deepEqual(
  Array.from(youtubeSources, (source) => source.label),
  ["1080p", "360p", "audio"],
  "YouTube's own player response gives the streams and their labels",
);
assert.equal(youtubeContext.bdmPageHasFullFiles(), false, "a YouTube stream is not a whole file");

const segmentContext = vm.createContext({
  URL,
  console,
  performance: {
    getEntriesByType: () => [
      { name: "https://video.example.fbcdn.net/segment-1.mp4?efg=9" },
      { name: "https://video.example.fbcdn.net/segment-2.mp4?efg=9" },
    ],
  },
  PerformanceObserver: class {
    observe() {}
  },
  document: {
    title: "A Facebook video",
    scripts: [facebookScript],
    querySelectorAll: () => [],
  },
  location: {
    href: "https://www.facebook.com/watch/?v=1",
    hostname: "www.facebook.com",
  },
});
vm.runInContext(read("lib/manifest.js"), segmentContext, { filename: "manifest.js" });
vm.runInContext(read("lib/media.js"), segmentContext, { filename: "media.js" });
vm.runInContext(read("content/page-media.js"), segmentContext, { filename: "page-media.js" });
vm.runInContext(read("content/page-sources.js"), segmentContext, { filename: "page-sources.js" });
segmentContext.bdmWatchMediaRequests();

const capturedOnFacebook = segmentContext.bdmCapturedSources();

/* ------------------------------------- the video the pointer is on, not a guess */

// A feed page: one document, two videos, each with its own HD and SD file.
const feedScript = { textContent: `,
  {"video_id":"11","playable_url":"https://video.example.fbcdn.net/a-sd.mp4?efg=1",
   "playable_url_quality_hd":"https://video.example.fbcdn.net/a-hd.mp4?efg=1"},
  {"video_id":"22","playable_url":"https://video.example.fbcdn.net/b-sd.mp4?efg=2",
   "playable_url_quality_hd":"https://video.example.fbcdn.net/b-hd.mp4?efg=2"}
` };

function feedContext(href) {
  const context = vm.createContext({
    URL,
    console,
    document: {
      title: "Facebook",
      scripts: [feedScript],
      querySelectorAll: () => [],
    },
    location: { href, hostname: "www.facebook.com" },
  });
  vm.runInContext(read("lib/manifest.js"), context, { filename: "manifest.js" });
  vm.runInContext(read("lib/media.js"), context, { filename: "media.js" });
  vm.runInContext(read("content/page-media.js"), context, { filename: "page-media.js" });
  vm.runInContext(read("content/page-sources.js"), context, { filename: "page-sources.js" });
  return context;
}

const feed = feedContext("https://www.facebook.com/");
assert.equal(
  feed.bdmPageSources().length,
  4,
  "the page's own list holds both videos' files",
);
assert.deepEqual(
  Array.from(feed.bdmVideoFullFiles(null)),
  [],
  "a feed that names no video offers nothing rather than another video's file",
);
assert.equal(
  feed.bdmVideoFileChoice(null).ambiguous,
  true,
  "and says so, so no caller falls back to the page's files",
);

// The player asked for both videos while the reader scrolled: the requests
// name two videos as well, so they cannot settle it either.
feed.bdmRememberMediaRequest("https://video.example.fbcdn.net/a-hd.mp4?efg=1");
feed.bdmRememberMediaRequest("https://video.example.fbcdn.net/b-hd.mp4?efg=2");
assert.deepEqual(
  Array.from(feed.bdmVideoFullFiles(null)),
  [],
  "two videos' requests are not one video's files",
);
assert.equal(feed.bdmVideoFileChoice(null).ambiguous, true);

// The player fetched one video's file while the feed shows two: that fetch is
// the one that autoplayed, and the pointer may be on the other post.
const autoplay = feedContext("https://www.facebook.com/");
autoplay.bdmRememberMediaRequest("https://video.example.fbcdn.net/b-hd.mp4?efg=2");
assert.deepEqual(
  Array.from(autoplay.bdmVideoFullFiles(null)),
  [],
  "one video's request on a feed of two is not the video on screen",
);
assert.equal(autoplay.bdmVideoFileChoice(null).ambiguous, true);

// One video on the page, named only by the page itself: that is an answer.
const single = feedContext("https://www.facebook.com/");
// A document of its own: the fixtures share one script object otherwise.
single.document.scripts = [
  {
    textContent: `,{"video_id":"11","playable_url":"https://video.example.fbcdn.net/a-sd.mp4?efg=1","playable_url_quality_hd":"https://video.example.fbcdn.net/a-hd.mp4?efg=1"}`,
  },
];
assert.deepEqual(
  Array.from(single.bdmVideoFullFiles(null)),
  [
    "https://video.example.fbcdn.net/a-hd.mp4?efg=1",
    "https://video.example.fbcdn.net/a-sd.mp4?efg=1",
  ],
  "a page with one video still offers its files",
);
assert.equal(single.bdmVideoFileChoice(null).ambiguous, false);

const watch = feedContext("https://www.facebook.com/watch/?v=22");
assert.deepEqual(
  Array.from(watch.bdmVideoFullFiles(null)),
  [
    "https://video.example.fbcdn.net/b-hd.mp4?efg=2",
    "https://video.example.fbcdn.net/b-sd.mp4?efg=2",
  ],
  "the watch page offers the video it names, and only that one",
);

// The title: a site's suffix comes off, a site's own name is not a title, and a
// video on a page with several is named by the post it sits in.
const titled = feedContext("https://www.facebook.com/watch/?v=22");
titled.document.title = "My clip | Facebook";
assert.equal(titled.bdmPageTitle(), "My clip");
titled.document.title = "Facebook";
assert.equal(titled.bdmPageTitle(), "", "the site's own name is not a video title");
assert.equal(titled.bdmPageName(), "Video");

titled.document.title = "Facebook";
const message = { textContent: "  The caption in the post  " };
const scope = {
  querySelector: (selector) =>
    selector === '[data-ad-preview="message"]' ? message : null,
};
assert.equal(
  titled.bdmVideoTitle({ closest: () => scope, parentElement: null }),
  "The caption in the post",
  "a video in a feed is named by the post it sits in",
);
assert.equal(
  titled.bdmVideoTitle(null),
  "Video",
  "with no element the page name is the answer",
);
assert.ok(
  capturedOnFacebook.every((url) => !url.includes("segment-")),
  "the pieces of a Facebook stream are not offered as files",
);
assert.ok(
  capturedOnFacebook.some((url) => url.includes("hd.mp4")),
  "the complete HD file is offered instead",
);