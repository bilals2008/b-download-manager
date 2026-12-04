// The benchmark driver: builds the engine benchmark, runs it, and puts the
// numbers beside curl's on the very same server.
//
//   node scripts/bench-download.mjs run --label after
//   node scripts/bench-download.mjs track --label after-track
//   node scripts/bench-download.mjs compare benchmarks/before-local.json benchmarks/after-local.json
//
// The engine's own benchmark (crates/idm-core/examples/download_bench) serves
// its files from loopback, so what it measures is the engine, the disk and the
// local network stack — never the reader's internet. `--rate` and `--latency`
// make that link behave like a slower one, which is how a bottleneck in the
// engine is told apart from a slow connection.
//
// Nothing here writes to the network: every address is 127.0.0.1.

import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const binary = join(root, "target", "release", "examples", process.platform === "win32" ? "download_bench.exe" : "download_bench");
const results = join(root, "benchmarks");

const args = process.argv.slice(2);
const command = args[0] ?? "run";

function flag(name, fallback) {
  const at = args.indexOf(name);
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback;
}

/** Build the benchmark, unless it is already there. */
function ensureBinary(rebuild) {
  if (!rebuild && existsSync(binary)) return;
  console.log("building the engine benchmark (release, one time)...");
  const build = spawnSync("cargo", ["build", "--release", "-p", "idm-core", "--example", "download_bench"], {
    cwd: root,
    stdio: "inherit",
  });
  if (build.status !== 0) {
    console.error("the benchmark could not be built");
    process.exit(1);
  }
}

function runEngine(extra) {
  const answer = spawnSync(binary, ["suite", ...extra], { cwd: root, encoding: "utf8" });
  process.stdout.write(answer.stdout ?? "");
  if (answer.status !== 0) {
    process.stderr.write(answer.stderr ?? "");
    process.exit(answer.status ?? 1);
  }
}

/** Start the standalone server and hand back its URL and child. */
function startServer(size, rate, latency) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      binary,
      ["serve", "--port", "0", "--size", String(size), "--rate", String(rate), "--latency", String(latency)],
      { cwd: root },
    );
    let output = "";
    const timer = setTimeout(() => reject(new Error("the benchmark server did not start")), 10000);
    child.stdout.on("data", (chunk) => {
      output += chunk.toString();
      const match = output.match(/READY (\S+)/);
      if (match) {
        clearTimeout(timer);
        resolve({ url: match[1], child });
      }
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`the benchmark server exited (${code})`));
    });
  });
}

/** curl's own numbers for the same URL, in the same shape. */
function curlTrials(url, size, trials) {
  const runs = [];
  for (let run = 0; run < trials; run += 1) {
    const target = join(root, "benchmarks", ".curl-probe.bin");
    const answer = spawnSync(
      "curl",
      ["-s", "--fail", "-o", target, "-w", "%{time_total} %{speed_download}", url],
      { cwd: root, encoding: "utf8" },
    );
    if (answer.status !== 0) {
      console.error(`curl failed: ${answer.stderr}`);
      process.exit(1);
    }
    rmSync(target, { force: true });
    const [seconds, bytesPerSecond] = answer.stdout.trim().split(/\s+/).map(Number);
    runs.push({
      seconds,
      mbps: (bytesPerSecond ?? 0) / 1_000_000,
      bytes: size,
      httpConnections: 1,
    });
  }
  return runs;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function summarize(name, runs) {
  return {
    name,
    mbps: median(runs.map((run) => run.mbps)),
    seconds: median(runs.map((run) => run.seconds)),
    connections: median(runs.map((run) => run.httpConnections ?? 0)),
  };
}

function printComparison(before, after) {
  const pct = (old, now) => (old > 0 ? `${(((now - old) / old) * 100).toFixed(1)} %` : "n/a");
  const line = (label, old, now) =>
    `${label.padEnd(22)} ${old.toFixed(2).padStart(10)} ${now.toFixed(2).padStart(10)} ${pct(old, now).padStart(10)}`;

  console.log("");
  console.log("metric                     before      after  improvement");
  console.log("------------------------------------------------------------");
  console.log(
    line("average speed (MB/s)", before.mbps, after.mbps),
  );
  console.log(
    line("completion time (s)", before.seconds, after.seconds),
  );
  console.log(
    line("tcp connections", before.connections, after.connections),
  );
}

async function compare(from, to) {
  const before = JSON.parse(readFileSync(from, "utf8"));
  const after = JSON.parse(readFileSync(to, "utf8"));

  if (before.kind === "track" || after.kind === "track") {
    const pick = (document) =>
      summarize(document.label, document.runs.map((run) => ({
        mbps: run.mbps,
        seconds: run.seconds,
        httpConnections: run.httpConnections,
      })));
    printComparison(pick(before), pick(after));
    return;
  }

  const byName = (document) => new Map(document.scenarios.map((scenario) => [
    scenario.name,
    summarize(scenario.name, scenario.trials.map((trial) => ({
      mbps: trial.avgMbps,
      seconds: trial.seconds,
      httpConnections: trial.httpConnections,
    }))),
  ]));
  const old = byName(before);
  const now = byName(after);
  for (const [name, scenario] of old) {
    if (!now.has(name)) continue;
    console.log(`\n${name}`);
    printComparison(scenario, now.get(name));
  }
}

async function main() {
  mkdirSync(results, { recursive: true });
  const label = flag("--label", "run");
  const trials = Number(flag("--trials", "3"));
  const full = args.includes("--full");

  if (command === "compare") {
    await compare(args[1], args[2]);
    return;
  }

  ensureBinary(args.includes("--rebuild"));

  if (command === "track") {
    const segments = flag("--segments", "40");
    const segmentSize = flag("--segment-size", String(256 * 1024));
    const latency = flag("--latency", "40");
    for (const legacy of [true, false]) {
      const suffix = legacy ? "one-client-per-fragment" : "one-client-per-track";
      console.log(`\n${suffix}`);
      const extra = [
        "track",
        "--segments", segments,
        "--segment-size", segmentSize,
        "--connections", "8",
        "--latency", latency,
        "--trials", String(trials),
        "--json", join(results, `${label}-${suffix}.json`),
        "--label", `${label}-${suffix}`,
      ];
      if (legacy) extra.push("--legacy");
      const answer = spawnSync(binary, extra, { cwd: root, encoding: "utf8" });
      process.stdout.write(answer.stdout ?? "");
    }
    return;
  }

  // The engine's five scenarios, once on the fast local link and once on a
  // link that behaves like a slow internet connection.
  runEngine(["--trials", String(trials), "--json", join(results, `${label}-local.json`), "--label", `${label}-local`, ...(full ? ["--full"] : [])]);
  runEngine([
    "--trials", String(trials),
    "--rate", "5000000",
    "--latency", "40",
    "--json", join(results, `${label}-wan.json`),
    "--label", `${label}-wan`,
    ...(full ? ["--full"] : []),
  ]);

  // The comparison client: curl against the same file and the same server.
  const size = Number(flag("--size", String(10 * 1024 * 1024)));
  const server = await startServer(size, 0, 0);
  try {
    const runs = curlTrials(server.url, size, trials);
    const document = { label: `${label}-curl`, kind: "curl", size, runs };
    writeFileSync(join(results, `${label}-curl.json`), JSON.stringify(document, null, 2));
    const summary = summarize("curl", runs);
    console.log(
      `\ncurl (one connection)   avg ${summary.mbps.toFixed(2)} MB/s  ${summary.seconds.toFixed(3)} s  (same server, same file)`,
    );
  } finally {
    server.child.kill();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
