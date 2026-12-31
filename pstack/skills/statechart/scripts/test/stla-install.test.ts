import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const stlaModule = pathToFileURL(path.join(here, "../stla.ts")).href;
const source = await localArchive();

async function localArchive() {
  const cached = path.join(os.homedir(), ".cache", "pstack-stla", "1.33.0", "stla-linux-x86_64.tar.gz");
  for (const file of ["/tmp/stla-audit/stla-linux-x86_64.tar.gz", cached])
    if (fs.existsSync(file)) return file;
  try {
    const response = await fetch(
      "https://github.com/vjeux/stlaplus/releases/download/v1.33.0/stla-linux-x86_64.tar.gz",
    );
    if (!response.ok) return undefined;
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "stla-archive-")), "stla.tar.gz");
    fs.writeFileSync(file, Buffer.from(await response.arrayBuffer()));
    return file;
  } catch {
    return undefined;
  }
}
const skip =
  process.platform !== "linux" || process.arch !== "x64"
    ? "the local linux-x64 archive matches this platform only"
    : !source && "no local sTLA+ archive to serve";

// Serves the local archive instead of GitHub, and holds every download open until all
// installers have started theirs, so the installs overlap.
const preload = (parties: number, corrupt: boolean) => `
const fs = require("node:fs");
const path = require("node:path");
const barrier = process.env.STLA_TEST_BARRIER;
fs.writeFileSync(path.join(barrier, "started-" + process.pid), "");
globalThis.fetch = async () => {
  const deadline = Date.now() + 20000;
  while (fs.readdirSync(barrier).length < ${parties} && Date.now() < deadline)
    await new Promise((r) => setTimeout(r, 20));
  const bytes = fs.readFileSync(${JSON.stringify(source)});
  if (${corrupt}) bytes[bytes.length >> 1] ^= 0xff;
  return new Response(bytes);
};
`;

function install(home: string, preloadFile: string) {
  return new Promise<{ code: number | null; out: string }>((resolve) => {
    const child = spawn(
      process.execPath,
      [
        "--disable-warning=ExperimentalWarning",
        "--require",
        preloadFile,
        "--input-type=module",
        "-e",
        `const { findStla } = await import(${JSON.stringify(stlaModule)}); console.log(await findStla());`,
      ],
      {
        env: {
          ...process.env,
          HOME: home,
          STLA: "",
          STLA_TEST_BARRIER: path.join(home, "barrier"),
        },
      },
    );
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out }));
  });
}

function setup(parties: number, corrupt = false) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "stla-install-"));
  fs.mkdirSync(path.join(home, "barrier"));
  const file = path.join(home, "preload.cjs");
  fs.writeFileSync(file, preload(parties, corrupt));
  return { home, file };
}

const cache = (home: string) => path.join(home, ".cache", "pstack-stla", "1.33.0");
const leftovers = (home: string) =>
  fs.readdirSync(cache(home)).filter((name) => name !== "stla");

test("concurrent sTLA+ installs all succeed and leave one complete install", { skip }, async (t) => {
  const { home, file } = setup(4);
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const results = await Promise.all([1, 2, 3, 4].map(() => install(home, file)));
  const binary = path.join(cache(home), "stla", "stla");
  for (const r of results) {
    assert.equal(r.code, 0, r.out);
    assert.equal(r.out.trim(), binary);
  }
  assert.ok(fs.statSync(binary).mode & 0o111, "installed binary is executable");
  const help = await new Promise<string>((resolve) => {
    const child = spawn(binary, ["tlc", "-help"]);
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.on("close", () => resolve(out));
  });
  assert.match(help, /TLC/);
  assert.deepEqual(leftovers(home), []);
});

test("an install that loses the race to an existing install keeps that install", { skip }, async (t) => {
  const { home, file } = setup(2);
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const winner = path.join(cache(home), "stla");
  const pending = Promise.all([1, 2].map(() => install(home, file)));
  const deadline = Date.now() + 15000;
  while (fs.readdirSync(path.join(home, "barrier")).length < 2 && Date.now() < deadline)
    await new Promise((r) => setTimeout(r, 20));
  // A finished install appears while both downloads are held, as a winner's would.
  fs.mkdirSync(winner, { recursive: true });
  fs.writeFileSync(path.join(winner, "stla"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  fs.writeFileSync(path.join(winner, "marker"), "winner");
  for (const r of await pending) {
    assert.equal(r.code, 0, r.out);
    assert.equal(r.out.trim(), path.join(winner, "stla"));
  }
  assert.equal(fs.readFileSync(path.join(winner, "marker"), "utf8"), "winner");
  assert.equal(fs.readFileSync(path.join(winner, "stla"), "utf8"), "#!/bin/sh\nexit 0\n");
  assert.deepEqual(leftovers(home), []);
});

test("a download with the wrong checksum installs nothing", { skip }, async (t) => {
  const { home, file } = setup(1, true);
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const r = await install(home, file);
  assert.notEqual(r.code, 0);
  assert.match(r.out, /checksum mismatch/);
  assert.ok(!fs.existsSync(path.join(cache(home), "stla")));
  assert.deepEqual(leftovers(home), []);
});
