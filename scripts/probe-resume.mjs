#!/usr/bin/env node
/*
  A live resume, against the application as it runs.

  Two phases, each serving one file of its own over a Range-capable HTTP
  server, handing the address to the application through the loopback bridge,
  and stopping the download part-way through:

    plain    the file is the same file when the download is resumed
    changed  the server has another validator and another length by then

  After the resume, two things are measured on the wire rather than asserted
  in a test: how many connections the resumed run opens, and whether any byte
  that is already on disk is asked for again.

    node scripts/probe-resume.mjs            # both phases
    node scripts/probe-resume.mjs --changed  # only the second
    node scripts/probe-resume.mjs --keep     # leave the files where they land
*/

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";

const BRIDGE = "http://127.0.0.1:27500";
const HEADERS = {
  "X-BDM-Client": "browser-extension",
  Origin: "moz-extension://probe-0000-0000",
};
const KEEP = process.argv.includes("--keep");
const ONLY_CHANGED = process.argv.includes("--changed");

const START = 48 * 1024 * 1024;
const GROWN = 60 * 1024 * 1024;
const CHUNK = 32 * 1024;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const mib = (bytes) => `${(bytes / 1024 / 1024).toFixed(2)} MiB`;
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

/* The file, with a pattern long enough that no two stretches of it look alike. */
const payload = Buffer.allocUnsafe(GROWN);
{
  let seed = 0x1234_5678;
  for (let at = 0; at < GROWN; at += 1) {
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
    payload[at] = seed >>> 24;
  }
}

async function call(path, method = "GET", body) {
  const response = await fetch(`${BRIDGE}${path}`, {
    method,
    headers: {
      ...HEADERS,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const answer = await response.json().catch(() => null);
  return { status: response.status, payload: answer };
}

async function rowOf(id) {
  const listed = await call("/v1/downloads");
  return (listed.payload?.data?.downloads ?? []).find((row) => row.id === id);
}

async function until(what, timeoutMs, check) {
  const started = Date.now();
  for (;;) {
    const value = await check();
    if (value) {
      return value;
    }
    if (Date.now() - started > timeoutMs) {
      throw new Error(`timed out waiting for ${what}`);
    }
    await sleep(120);
  }
}

/* One stop-and-resume of a file the probe serves itself. */
async function phase({ changed }) {
  let length = START;
  let tag = '"probe-1"';

  /* What the server saw. `open` is the number of range responses being written
     right now, which is the number of connections the application is using. */
  let open = 0;
  let peak = 0;
  let watching = false;
  let peakAfter = 0;
  const requests = [];

  const server = createServer(async (request, response) => {
    response.setMaxListeners(0);
    const asked = /bytes=(\d+)-(\d*)/.exec(request.headers.range || "");
    if (!asked) {
      response.writeHead(200, {
        "Content-Length": length,
        "Accept-Ranges": "bytes",
        ETag: tag,
      });
      response.end(payload.subarray(0, length));
      return;
    }
    const start = Number(asked[1]);
    const end = asked[2] === "" ? length - 1 : Math.min(Number(asked[2]), length - 1);
    requests.push({ at: Date.now(), start, end });

    open += 1;
    peak = Math.max(peak, open);
    if (watching) {
      peakAfter = Math.max(peakAfter, open);
    }
    response.on("close", () => {
      open -= 1;
    });

    response.writeHead(206, {
      "Content-Range": `bytes ${start}-${end}/${length}`,
      "Content-Length": end - start + 1,
      "Accept-Ranges": "bytes",
      ETag: tag,
    });

    for (let at = start; at <= end; at += CHUNK) {
      if (response.destroyed || response.writableEnded) {
        return;
      }
      const slice = payload.subarray(at, Math.min(at + CHUNK, end + 1));
      if (!response.write(slice)) {
        await Promise.race([
          new Promise((done) => response.once("drain", done)),
          new Promise((done) => response.once("close", done)),
        ]);
      }
      await sleep(12);
    }
    response.end();
  });

  const checks = [];
  const check = (name, ok, detail) => {
    checks.push({ name, ok: Boolean(ok), detail });
    console.log(`  ${ok ? "ok  " : "FAIL"} ${name}${ok || !detail ? "" : ` — ${detail}`}`);
  };

  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const source = `http://127.0.0.1:${server.address().port}/resume-probe.bin`;
  const name = `bdm-probe-${changed ? "changed" : "plain"}-${Date.now().toString(36)}.bin`;

  try {
    console.log(`\nserving ${mib(length)} (${tag}) from ${source}`);
    const handed = await call("/v1/downloads", "POST", { url: source, name, mode: "direct" });
    assert.equal(handed.status, 200, JSON.stringify(handed.payload));
    const row = handed.payload?.data ?? {};
    const id = row.id;
    const dest = row.dest;
    console.log(`the app took it as row ${id} -> ${dest}`);

    const startedAt = Date.now();
    await until("a third of the file", 60000, async () => {
      const now = await rowOf(id);
      return now && now.downloaded >= length * 0.3 ? now : null;
    });
    const first = await rowOf(id);
    const firstSeconds = (Date.now() - startedAt) / 1000;
    const firstRate = first.downloaded / firstSeconds / 1024 / 1024;
    console.log(
      `first run: ${first.connections} connections, ${mib(first.downloaded)} in ` +
        `${firstSeconds.toFixed(2)} s (${firstRate.toFixed(2)} MiB/s), peak ${peak} at once`,
    );

    const pause = await call(`/v1/downloads/${id}/pause`, "POST", {});
    check("pausing is accepted", pause.status === 200, `got ${pause.status}`);
    await until("the pause to land", 10000, async () => {
      const now = await rowOf(id);
      return now && now.status !== "running" ? now : null;
    });
    const stopped = await call(`/v1/downloads/${id}/cancel`, "POST", {});
    check("stopping keeps the bytes", stopped.status === 200, `got ${stopped.status}`);
    const parked = await until("the stop to land", 15000, async () => {
      const now = await rowOf(id);
      return now && /cancel/i.test(now.status) ? now : null;
    });
    // The task of the stopped run writes its manifest as it winds down.
    await sleep(400);

    const onDisk = parked.downloaded;
    const finishedRanges = parked.segments.filter(
      (segment) => segment.size !== null && segment.downloaded >= segment.size,
    ).length;
    console.log(
      `stopped at ${mib(onDisk)}: ${finishedRanges} of ${parked.segments.length} ranges complete`,
    );

    if (changed) {
      length = GROWN;
      tag = '"probe-2"';
      console.log(`the server is now ${mib(length)} (${tag}) — another file by its own account`);
    }
    const served = length;

    /* Every range keeps the bytes it has as a prefix of itself, so the bytes on
       disk are one interval per range. A resumed request must touch none of
       them: an offset at the end of an interval is the next byte, not a repeat. */
    const kept = parked.segments.map((segment) => ({
      start: segment.start,
      end: segment.start + segment.downloaded,
    }));

    const mark = requests.length;
    watching = true;
    peakAfter = 0;
    const resumedAt = Date.now();
    const resume = await call(`/v1/downloads/${id}/resume`, "POST", {});
    check("resuming is accepted", resume.status === 200, `got ${resume.status}`);

    const after = await until("the resumed plan", 20000, async () => {
      const now = await rowOf(id);
      return now && now.downloaded > onDisk ? now : null;
    });
    const planAfter = after.segments.length;
    const covered = after.segments.reduce((total, segment) => total + (segment.size ?? 0), 0);
    console.log(
      `resumed: plan of ${planAfter} ranges covering ${mib(covered)}, ${open} open ` +
        `connections at this instant`,
    );

    const finished = await until("the download to finish", 180000, async () => {
      const now = await rowOf(id);
      return now && /complete/i.test(now.status) ? now : null;
    });
    const resumeSeconds = (Date.now() - resumedAt) / 1000;
    const afterResume = requests.slice(mark).filter(
      (request) => !(request.start === 0 && request.end === 0),
    );
    const refetched = afterResume.reduce((total, request) => {
      let overlap = 0;
      for (const interval of kept) {
        const from = Math.max(request.start, interval.start);
        const to = Math.min(request.end + 1, interval.end);
        if (to > from) {
          overlap += to - from;
        }
      }
      return total + overlap;
    }, 0);
    const wanted = served - onDisk;
    const resumeRate = wanted / resumeSeconds / 1024 / 1024;
    const bytes = existsSync(dest) ? readFileSync(dest) : null;

    console.log(
      `answer: ${finished.downloaded} bytes, ${afterResume.length} range requests after the ` +
        `resume, peak ${peakAfter} connections at once`,
    );
    console.log(
      `        ${mib(wanted)} at ${resumeRate.toFixed(2)} MiB/s ` +
        `(the first run got ${firstRate.toFixed(2)} MiB/s)`,
    );

    check("every byte of the file the server has now was written", finished.downloaded === served,
      `it says ${finished.downloaded}, the server has ${served}`);
    check(
      "the file on disk is that file",
      bytes !== null && digest(bytes) === digest(payload.subarray(0, served)),
      bytes === null ? "the file is not there" : digest(bytes),
    );
    check(
      "the resumed plan covers the whole file the server has now",
      covered === served,
      `${mib(covered)} covered, ${mib(served)} served`,
    );
    /* A fresh start plans one range and grows to the connection limit as the
       bytes move, so the plan the stop left is the baseline here: a resume
       that came back on half its connections would have lost ranges the stop
       had, and the peak check below would see fewer open at once. */
    check(
      "the resumed plan lost none of the ranges the stop left",
      planAfter >= parked.segments.length,
      `${planAfter} ranges in the resumed plan, the stop left ${parked.segments.length}`,
    );
    check(
      "the resumed run opened as many connections at once as the first run",
      peakAfter >= peak,
      `${peakAfter} at once against ${peak} on the first run`,
    );
    check(
      "not a byte that was on disk was asked for again",
      refetched === 0,
      `${refetched} bytes of the ${mib(onDisk)} already on disk were asked for again`,
    );
    /* The rate above counts the final assembly too, so it is printed and not
       judged; how many connections the resumed run holds is what halves the
       speed, and that is the check above. */
    console.log(
      `        the first run was ${firstRate.toFixed(2)} MiB/s at its stop point`,
    );

    if (dest && !KEEP) {
      rmSync(dest, { force: true });
    }
    return checks;
  } finally {
    server.close();
  }
}

const ping = await call("/v1/ping");
assert.equal(ping.status, 200, "the application must be running on the bridge");
console.log(`bridge: ${BRIDGE}`);

const asked = [];
if (!ONLY_CHANGED) {
  asked.push(await phase({ changed: false }));
}
asked.push(await phase({ changed: true }));

const all = asked.flat();
const failed = all.filter((entry) => !entry.ok);
console.log(`\nresume probe: ${all.length - failed.length}/${all.length} checks pass`);
assert.equal(failed.length, 0, "the running app did not resume the way the engine says");
