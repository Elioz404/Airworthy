#!/usr/bin/env node
// Writes test/fixtures/FROZEN.sha256: one "sha256  path" line per fixture file, sorted by path.
// Also exports the helpers used by verify-frozen.mjs.
import { createHash } from "node:crypto";
import { readFileSync, existsSync, readdirSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { join, relative, sep, extname, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const DIRS = ["test/fixtures/scenarios", "test/fixtures/held-out", "test/fixtures/battery"];
export const FROZEN = "test/fixtures/FROZEN.sha256";

// Text files are hashed with CRLF normalized to LF so a Windows checkout with
// core.autocrlf produces the same hashes as CI.
const TEXT_EXT = new Set([".json", ".md", ".txt", ".yml", ".yaml", ".js", ".mjs"]);

function walk(dir, out) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(relative(ROOT, p).split(sep).join("/"));
  }
  return out;
}

export function listFiles() {
  const files = [];
  for (const d of DIRS) {
    const abs = join(ROOT, d);
    if (existsSync(abs)) walk(abs, files);
  }
  return files.sort();
}

export function hashFile(rel) {
  let buf = readFileSync(join(ROOT, rel));
  if (TEXT_EXT.has(extname(rel).toLowerCase())) {
    buf = Buffer.from(buf.toString("utf8").replace(/\r\n/g, "\n"), "utf8");
  }
  return createHash("sha256").update(buf).digest("hex");
}

export function compute() {
  return new Map(listFiles().map((f) => [f, hashFile(f)]));
}

export function serialize(map) {
  return [...map.entries()].map(([p, h]) => `${h}  ${p}\n`).join("");
}

export function parse(text) {
  const map = new Map();
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const m = line.match(/^([0-9a-f]{64}) {2}(.+)$/);
    if (!m) throw new Error(`Malformed line in ${FROZEN}: ${line}`);
    map.set(m[2], m[1]);
  }
  return map;
}

const isMain =
  process.argv[1] &&
  fileURLToPath(import.meta.url).toLowerCase() === resolve(process.argv[1]).toLowerCase();
if (isMain) {
  const map = compute();
  const out = join(ROOT, FROZEN);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, serialize(map), "utf8");
  console.log(`freeze: wrote ${FROZEN} (${map.size} file(s)).`);
}
