#!/usr/bin/env node
// Vocabulary lint (SPEC section 12).
// 1. Scans user-facing files for the blacklisted vocabulary, case-insensitively, as whole
//    words or phrases: every Markdown file at the root and in docs/ (except docs/SPEC.md),
//    the user-facing keys of manifest.yml (title, label, description), translation files in
//    locales/, and the strings and JSX text of every source file under src/ (tests excluded).
// 2. If private/forbidden-names.txt exists (gitignored, one name per line), scans every
//    tracked or not-ignored text file for those names. If it is missing, a warning is
//    printed: the names check did not run.
// Prints file:line:term for every hit and exits 1 if there is any hit.
// Missing files are fine: an empty repo passes.

import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep, extname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SELF = "scripts/lint-vocab.mjs";
const EXEMPT = new Set(["docs/SPEC.md", SELF]);

// SPEC 12: the whole list is enforced case-insensitively (whole words / phrases).
const TERMS = [
  "seal", "sealed", "tamper", "cheat", "break it", "brief", "sign-off", "waiver", "record",
  "condition", "passed then changed", "carried forward", "accepted", "proof", "verified",
  "receipt", "evidence", "override", "CANNOT DETERMINE", "principal", "as me", "approve",
  "Who should approve", "demo bank", "Load sample", "Remove sample data", "Reset the scene",
  "Run live", "Checked on a brand-new site", "promise", "commitment", "tripwire", "assumption",
  "retired", "Condition met", "gate", "readiness", "placard", "Dispatch", "faces", "hero",
  "PASS", "FAIL", "MEL", "INOP",
];

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const phraseRe = (term, flags) =>
  new RegExp(
    "(?<![A-Za-z0-9_])" + term.split(/\s+/).map(escapeRe).join("\\s+") + "(?![A-Za-z0-9_])",
    flags,
  );

const RULES = TERMS.map((t) => ({ term: t, re: phraseRe(t, "gi") }));

const toPosix = (p) => p.split(sep).join("/");

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".git") continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else out.push(toPosix(relative(ROOT, p)));
  }
  return out;
}

// ---------- extraction of user-facing text ----------

// Returns [{line, text}] segments.
function wholeFile(src) {
  return src.split(/\r?\n/).map((text, i) => ({ line: i + 1, text }));
}

// JS/TS/JSX: string literals, template literal text, JSX text. Comments are skipped.
function jsText(src) {
  const segs = [];
  let i = 0;
  let line = 1;
  const n = src.length;
  let codeBuf = "";
  let codeLine = 1;
  const flushCode = () => {
    // JSX text: content between '>' and '<' / '{' in code.
    const re = />([^<>{}]+)(?=[<{])/g;
    let m;
    while ((m = re.exec(codeBuf))) {
      const before = codeBuf.slice(0, m.index + 1);
      const l = codeLine + (before.match(/\n/g) || []).length;
      const parts = m[1].split("\n");
      parts.forEach((p, k) => {
        if (p.trim()) segs.push({ line: l + k, text: p });
      });
    }
    codeBuf = "";
  };
  const pushStr = (startLine, s) => {
    s.split("\n").forEach((p, k) => segs.push({ line: startLine + k, text: p }));
  };
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === "/" && d === "/") {
      while (i < n && src[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && d === "*") {
      i += 2;
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) {
        if (src[i] === "\n") {
          line++;
          codeBuf += "\n";
        }
        i++;
      }
      i += 2;
      continue;
    }
    // An apostrophe between two letters (can't, it's) is JSX text, never a string start.
    if (c === "'" && /[A-Za-z]/.test(src[i - 1] || "") && /[A-Za-z]/.test(d || "")) {
      if (codeBuf === "") codeLine = line;
      codeBuf += c;
      i++;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      flushCode();
      const q = c;
      const startLine = line;
      let s = "";
      i++;
      while (i < n && src[i] !== q) {
        if (src[i] === "\\") {
          s += src[i + 1] === "n" ? " " : src[i + 1] || "";
          i += 2;
          continue;
        }
        if (q === "`" && src[i] === "$" && src[i + 1] === "{") {
          // skip interpolation (nesting-aware, simple)
          let depth = 1;
          i += 2;
          s += " ";
          while (i < n && depth > 0) {
            if (src[i] === "{") depth++;
            else if (src[i] === "}") depth--;
            if (src[i] === "\n") {
              line++;
              s += "\n";
            }
            i++;
          }
          continue;
        }
        if (src[i] === "\n") {
          if (q !== "`") break; // unterminated quote (e.g. apostrophe in JSX text)
          line++;
        }
        s += src[i];
        i++;
      }
      i++;
      pushStr(startLine, s);
      codeLine = line;
      continue;
    }
    if (codeBuf === "") codeLine = line;
    if (c === "\n") line++;
    codeBuf += c;
    i++;
  }
  flushCode();
  return segs;
}

// manifest.yml: values of the keys shown to users (title / label / description).
function manifestText(src) {
  const segs = [];
  src.split(/\r?\n/).forEach((text, i) => {
    const m = text.match(/^\s*-?\s*(title|label|description)\s*:\s*(.*)$/i);
    if (m && m[2].trim()) segs.push({ line: i + 1, text: m[2] });
  });
  return segs;
}

// ---------- scanning ----------

const hits = [];

function scanSegments(file, segs, rules) {
  for (const { line, text } of segs) {
    for (const { term, re } of rules) {
      re.lastIndex = 0;
      if (re.test(text)) hits.push(`${file}:${line}:${term}`);
    }
  }
}

function read(file) {
  try {
    return readFileSync(join(ROOT, file), "utf8");
  } catch {
    return null;
  }
}

// 1. Blacklist over user-facing files.
const userFacing = [];
const mdIn = (dir) =>
  existsSync(join(ROOT, dir))
    ? readdirSync(join(ROOT, dir))
        .filter((n) => n.toLowerCase().endsWith(".md"))
        .map((n) => (dir === "." ? n : `${dir}/${n}`))
        .filter((f) => statSync(join(ROOT, f)).isFile())
    : [];
for (const f of [...mdIn("."), ...mdIn("docs")].sort()) userFacing.push({ file: f, kind: "text" });
if (existsSync(join(ROOT, "manifest.yml"))) userFacing.push({ file: "manifest.yml", kind: "manifest" });
for (const f of walk(join(ROOT, "locales"))) {
  if (extname(f) === ".json") userFacing.push({ file: f, kind: "text" });
}
const isTest = (f) =>
  /(^|\/)(__tests__|tests?)\//.test(f) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(f);
for (const f of walk(join(ROOT, "src"))) {
  if ([".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"].includes(extname(f)) && !isTest(f)) {
    userFacing.push({ file: f, kind: "js" });
  }
}

for (const { file, kind } of userFacing) {
  if (EXEMPT.has(file)) continue;
  const src = read(file);
  if (src == null) continue;
  const segs = kind === "js" ? jsText(src) : kind === "manifest" ? manifestText(src) : wholeFile(src);
  scanSegments(file, segs, RULES);
}

// 2. Forbidden names over every tracked / not-ignored text file.
const namesFile = join(ROOT, "private", "forbidden-names.txt");
const namesChecked = existsSync(namesFile);
if (!namesChecked) {
  console.warn(
    "lint:vocab: WARNING: private/forbidden-names.txt is missing, so the names check did not run.",
  );
}
if (namesChecked) {
  const names = readFileSync(namesFile, "utf8")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith("#"));
  const nameRules = names.map((t) => ({ term: t, re: phraseRe(t, "gi") }));
  let files;
  try {
    files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
      .split("\0")
      .filter(Boolean);
  } catch {
    files = walk(ROOT).filter((f) => !f.startsWith("private/"));
  }
  for (const file of files) {
    if (file.startsWith("private/")) continue;
    let buf;
    try {
      buf = readFileSync(join(ROOT, file));
    } catch {
      continue;
    }
    if (buf.includes(0)) continue; // binary
    scanSegments(file, wholeFile(buf.toString("utf8")), nameRules);
  }
}

if (hits.length) {
  for (const h of hits) console.error(h);
  console.error(`lint:vocab: ${hits.length} hit(s).`);
  process.exit(1);
}
console.log(
  `lint:vocab: no vocabulary hits (${userFacing.length} user-facing file(s) scanned); ` +
    (namesChecked ? "names check clean." : "names check NOT run (see warning)."),
);
