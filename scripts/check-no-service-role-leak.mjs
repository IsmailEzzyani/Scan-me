import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, "src");
const ENV_FILES = [".env", ".env.local", ".env.example", ".env.production"];
const FORBIDDEN_RE = /NEXT_PUBLIC_[A-Z0-9_]*SERVICE_ROLE/i;

const violations = [];

for (const name of ENV_FILES) {
  const p = path.join(ROOT, name);
  if (!fs.existsSync(p)) continue;
  const lines = fs.readFileSync(p, "utf8").split(/\r?\n/);
  lines.forEach((line, idx) => {
    if (/^\s*#/.test(line)) return;
    if (FORBIDDEN_RE.test(line)) violations.push(`${name}:${idx + 1}: ${line.trim()}`);
  });
}

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
      const lines = fs.readFileSync(full, "utf8").split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (FORBIDDEN_RE.test(line)) {
          violations.push(`${path.relative(ROOT, full)}:${idx + 1}: ${line.trim()}`);
        }
      });
    }
  }
}

if (fs.existsSync(SRC_DIR)) walk(SRC_DIR);

if (violations.length > 0) {
  console.error("ERROR: NEXT_PUBLIC_* variable referencing SERVICE_ROLE detected:");
  for (const v of violations) console.error("  " + v);
  process.exit(1);
}
console.log("service_role leak check passed (0 NEXT_PUBLIC_*SERVICE_ROLE* references).");
