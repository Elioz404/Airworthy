#!/usr/bin/env node
// Dependency rule (docs/ARCHITECTURE.md section 1): every import in src/ must point the way the
// layers allow. Prints file: import for every violation and exits 1 if there is any.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(ROOT, "src");
const posix = (p) => p.split(sep).join("/");

// layer -> {packages: allowed bare imports, paths: allowed src-relative prefixes}
const RULES = {
  domain: { packages: ["node:crypto"], paths: ["domain/"] },
  ports: { packages: [], paths: ["ports/", "domain/"] },
  application: { packages: [], paths: ["application/", "domain/", "ports/"] },
  adapters: { packages: ["@forge/api", "@forge/kvs"], paths: ["adapters/", "domain/", "ports/"] },
  handlers: { packages: ["@forge/resolver"], paths: ["handlers/", "domain/", "application/"] },
  frontend: { packages: ["react", "@forge/react", "@forge/bridge"], paths: ["frontend/", "domain/constants.js", "domain/text/"] },
};
const ROOT_FILES = new Set(["index.js", "composition.js"]); // composition root: may wire anything

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(m?js|jsx)$/.test(name)) out.push(p);
  }
  return out;
}

const IMPORT_RE = /(?:^|\n)\s*(?:import|export)\s[^;]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;

const violations = [];
for (const file of walk(SRC)) {
  const rel = posix(relative(SRC, file));
  if (ROOT_FILES.has(rel)) continue;
  const layer = rel.split("/")[0];
  const rule = RULES[layer];
  if (!rule) {
    violations.push(`${rel}: not inside a known layer`);
    continue;
  }
  const src = readFileSync(file, "utf8");
  for (const m of src.matchAll(IMPORT_RE)) {
    const spec = m[1] ?? m[2];
    if (spec.startsWith(".")) {
      const target = posix(relative(SRC, resolve(dirname(file), spec)));
      if (!rule.paths.some((p) => target === p || target.startsWith(p))) violations.push(`${rel}: ${spec}`);
    } else if (!rule.packages.includes(spec)) {
      violations.push(`${rel}: ${spec}`);
    }
  }
}

if (violations.length) {
  for (const v of violations) console.log(v);
  console.log(`check:layers: ${violations.length} violation(s).`);
  process.exit(1);
}
console.log("check:layers: ok (every import follows the dependency rule).");
