// Opt-in check of sTLA+ against Java TLC. Set PSTACK_TLC_JAR to a tla2tools.jar.
// Without it, both tests skip, so the main test run does not need Java.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { findStla } from "../stla.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const corpus = path.join(here, "corpus");
const jar = process.env.PSTACK_TLC_JAR;
const java = process.env.JAVA ?? "java";

// tla2tools.jar from https://github.com/tlaplus/tlaplus/releases/tag/v1.8.0
// (TLC2 Version 2026.12.31.003343). Its ModelConfig.java is identical to the one in
// TLC 2026.12.16, the release sTLA+ follows.
const PINNED = new Map([
  ["649f217632db06cd5ae2f6e4fc82a0ea0872e6471f7b6b59fe19a3e02db5abdf", "TLC 1.8.0"],
]);

const skip = !jar && "set PSTACK_TLC_JAR to a pinned tla2tools.jar to compare with Java TLC";

function checkJar() {
  const digest = createHash("sha256").update(fs.readFileSync(jar!)).digest("hex");
  assert.ok(
    PINNED.has(digest),
    `${jar} has sha256 ${digest}, which is not a pinned tla2tools.jar (${[...PINNED.values()].join(", ")})`,
  );
}

function oracle(command: string, args: string[], files: string[]) {
  const r = spawnSync(command, args, {
    input: `${files.join("\n")}\n`,
    encoding: "utf8",
    maxBuffer: 1 << 28,
    timeout: 120000,
  });
  assert.equal(r.status, 0, r.error?.message ?? r.stderr);
  return r.stdout
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as unknown);
}

test("ConfigOracle reads configs the same under Java TLC and sTLA+", { skip }, async (t) => {
  checkJar();
  const stla = process.env.STLA ?? (await findStla());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "java-tlc-oracle-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files: string[] = [];
  for (const name of fs.readdirSync(corpus).sort()) {
    const src = path.join(corpus, name);
    for (const f of fs.readdirSync(src)) if (f.endsWith(".cfg")) files.push(path.join(src, f));
  }
  const extra: Record<string, string> = {
    "type-names.cfg": "INIT Init\nNEXT Next\nINVARIANT TYPE TYPE_CONSTRAINT\n",
    "type-section.cfg": "INIT Init\nNEXT Next\nTYPE TypeOK\n",
    "type-constraint-section.cfg": "INIT Init\nNEXT Next\nTYPE_CONSTRAINT TypeOK\n",
    "alias-postcondition.cfg": "ALIAS Foo\nPOSTCONDITION Bar\n",
    "open-comment.cfg": "INVARIANT TypeOK (* unterminated\n",
  };
  for (const [name, text] of Object.entries(extra)) {
    const file = path.join(dir, name);
    fs.writeFileSync(file, text);
    files.push(file);
  }
  const fromJava = oracle(java, ["-cp", jar!, path.join(here, "ConfigOracle.java")], files);
  const fromStla = oracle(stla, ["-cp", here, "ConfigOracle"], files);
  assert.equal(fromJava.length, files.length);
  assert.equal(fromStla.length, files.length);
  for (let i = 0; i < files.length; i++)
    assert.deepEqual(fromStla[i], fromJava[i], `${path.basename(files[i])} (${files[i]})`);
});

type Verdict = { status: number | null; errors: string[]; states: string; ok: boolean };

function verdict(status: number | null, out: string): Verdict {
  const lines = out.split(/\r?\n/);
  return {
    status,
    errors: lines.filter(
      (l) => /^(Error|Fatal error):/.test(l) && !/behavior up to this point/.test(l),
    ),
    states: (lines.find((l) => /^\d+ states generated/.test(l)) ?? "").replace(/ found.*/, " found"),
    ok: lines.some((l) => l.includes("No error has been found")),
  };
}

function run(tool: "java" | "stla", stla: string, dir: string, cfg: string, module: string) {
  const tmp = path.join(dir, `tmp-${tool}`);
  fs.mkdirSync(tmp);
  const args = [
    "-workers",
    "1",
    "-fp",
    "0",
    "-lncheck",
    "final",
    "-cleanup",
    "-metadir",
    path.join(dir, `states-${tool}`),
    "-config",
    cfg,
    module,
  ];
  const r =
    tool === "java"
      ? spawnSync(java, [`-Djava.io.tmpdir=${tmp}`, "-XX:+UseParallelGC", "-cp", jar!, "tlc2.TLC", ...args], {
          cwd: dir,
          encoding: "utf8",
          timeout: 120000,
        })
      : spawnSync(stla, [`-Djava.io.tmpdir=${tmp}`, "tlc", ...args], {
          cwd: dir,
          encoding: "utf8",
          timeout: 120000,
        });
  assert.ifError(r.error);
  return verdict(r.status, `${r.stdout ?? ""}${r.stderr ?? ""}`);
}

for (const name of fs.readdirSync(corpus).sort()) {
  test(`${name} gets the same verdict from Java TLC and sTLA+`, { skip }, async (t) => {
    checkJar();
    const stla = process.env.STLA ?? (await findStla());
    const src = path.join(corpus, name);
    const cfg = fs.readdirSync(src).find((f) => f.endsWith(".cfg"));
    assert.ok(cfg, `${name} has no .cfg`);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "java-tlc-corpus-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    for (const f of fs.readdirSync(src))
      if (/\.(tla|cfg)$/.test(f)) fs.copyFileSync(path.join(src, f), path.join(dir, f));
    const module = cfg.slice(0, -4);
    const fromJava = run("java", stla, dir, cfg, module);
    const fromStla = run("stla", stla, dir, cfg, module);
    assert.deepEqual(fromStla, fromJava, `${name}: sTLA+ ${JSON.stringify(fromStla)} vs Java TLC ${JSON.stringify(fromJava)}`);
  });
}
