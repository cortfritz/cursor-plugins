import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const STLA_VERSION = "1.33.0";

const RELEASE = `https://github.com/vjeux/stlaplus/releases/download/v${STLA_VERSION}`;

const ASSETS: {
  [key: string]: { file: string; sha256: string; binary: string };
} = {
  "linux-x64": {
    file: "stla-linux-x86_64.tar.gz",
    sha256: "b2132c089a0bfdd11b094725748b24cc007acf0b38edcf954f0351f5dc68cae3",
    binary: "stla/stla",
  },
  "linux-arm64": {
    file: "stla-linux-arm64.tar.gz",
    sha256: "3fe78b4a10cb1b45292f12ff67f65c08e9d262cee358394cb1faab1c3d46c190",
    binary: "stla/stla",
  },
  "darwin-arm64": {
    file: "stla-macos-arm64.tar.gz",
    sha256: "d691a2bb7afa8102aaa2cb79aabc41aa8bf362f94932f448f9da0948f165e22d",
    binary: "stla/stla",
  },
  "darwin-x64": {
    file: "stla-macos-x86_64.tar.gz",
    sha256: "d551da76bdc3bcb07177fbdf2dd0882a7144e004176acacce9c18f64bde18e79",
    binary: "stla/stla",
  },
  "win32-x64": {
    file: "stla-windows-x86_64.zip",
    sha256: "eb58b78f5fea6ae78a87ca1e17e0ac9d8479dbc4519d00e15e19bf58494c9a70",
    binary: "stla/stla.exe",
  },
};

const cacheRoot = () =>
  path.join(os.homedir() || os.tmpdir(), ".cache", "pstack-stla", STLA_VERSION);

const assetOf = () => {
  const asset = ASSETS[`${process.platform}-${process.arch}`];
  if (!asset)
    throw new Error(
      `sTLA+ has no build for ${process.platform} ${process.arch}. Set STLA to an stla binary.`,
    );
  return asset;
};

async function download(url: string, dest: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Cannot download ${url}: HTTP ${response.status}`);
  // "wx" refuses to overwrite, so no other install can write this file.
  fs.writeFileSync(dest, Buffer.from(await response.arrayBuffer()), { flag: "wx" });
}

function extract(archive: string, dest: string) {
  const r = spawnSync("tar", ["-xf", archive, "-C", dest], { encoding: "utf8" });
  if (r.status !== 0)
    throw new Error(`Cannot extract ${archive}: ${r.stderr.trim() || r.error?.message || r.status}`);
}

const uniqueName = (label: string) =>
  `.install-${label}-${process.pid}-${randomBytes(8).toString("hex")}`;

// Another install can finish between the existence check and the rename, and Windows
// can report that as EPERM or EACCES instead of EEXIST or ENOTEMPTY.
const lostRace = (error: unknown) =>
  ["EEXIST", "ENOTEMPTY", "EPERM", "EACCES"].includes((error as NodeJS.ErrnoException).code ?? "");

export async function findStla(): Promise<string> {
  if (process.env.STLA) return process.env.STLA;
  const asset = assetOf();
  const root = cacheRoot();
  const installed = path.join(root, path.dirname(asset.binary));
  const binary = path.join(root, asset.binary);
  if (fs.existsSync(binary)) return binary;
  fs.mkdirSync(root, { recursive: true });
  // Each install downloads to its own file and extracts into its own directory, then
  // renames the extracted directory into place, so concurrent installs never share a path.
  const archive = path.join(root, uniqueName("download"));
  const staging = path.join(root, uniqueName("extract"));
  try {
    await download(`${RELEASE}/${asset.file}`, archive);
    const digest = createHash("sha256").update(fs.readFileSync(archive)).digest("hex");
    if (digest !== asset.sha256)
      throw new Error(
        `sTLA+ ${STLA_VERSION} checksum mismatch for ${asset.file}: got ${digest}, expected ${asset.sha256}`,
      );
    fs.mkdirSync(staging);
    extract(archive, staging);
    const extracted = path.join(staging, path.dirname(asset.binary));
    const extractedBinary = path.join(staging, asset.binary);
    if (!fs.existsSync(extractedBinary))
      throw new Error(`sTLA+ extract did not produce ${asset.binary}`);
    if (process.platform !== "win32") fs.chmodSync(extractedBinary, 0o755);
    try {
      fs.renameSync(extracted, installed);
    } catch (error) {
      // A concurrent install won the race. Its rename was atomic, so its binary is complete.
      if (lostRace(error) && fs.existsSync(binary)) return binary;
      throw error;
    }
    return binary;
  } catch (error) {
    throw error instanceof Error
      ? error
      : new Error(`Cannot install sTLA+ ${STLA_VERSION}: ${String(error)}`);
  } finally {
    fs.rmSync(archive, { force: true });
    fs.rmSync(staging, { recursive: true, force: true });
  }
}
