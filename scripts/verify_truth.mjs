#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const ALLOWED_EXTS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.env', '.example', '.toml']);

function walkFiles(relDir) {
  const fullDir = path.join(ROOT, relDir);
  if (!fs.existsSync(fullDir)) return [];
  const stat = fs.statSync(fullDir);
  if (stat.isFile()) return [fullDir];

  const results = [];
  for (const entry of fs.readdirSync(fullDir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '.expo') continue;
    const fullPath = path.join(fullDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(path.relative(ROOT, fullPath)));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name);
      if (ALLOWED_EXTS.has(ext) || entry.name.startsWith('.env')) {
        results.push(fullPath);
      }
    }
  }
  return results;
}

const violations = [];

// 1. Secret / CoinGecko key leak guard in mobile app & public config
const secretScanTargets = ['src', 'app', 'components', 'plugins', '.env.example', 'app.json'];
const cgKeyLiteralRe = /\bCG-[A-Za-z0-9_-]{8,}\b/;

for (const target of secretScanTargets) {
  for (const filePath of walkFiles(target)) {
    const rel = path.relative(ROOT, filePath);
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split(/\r?\n/);

    lines.forEach((line, idx) => {
      const isEnvComment = rel.endsWith('.env.example') && line.trim().startsWith('#');
      if (!isEnvComment && line.includes('COINGECKO_API_KEY')) {
        violations.push(`[KEY_LEAK] ${rel}:${idx + 1} references COINGECKO_API_KEY`);
      }
      if (cgKeyLiteralRe.test(line)) {
        violations.push(`[KEY_LEAK] ${rel}:${idx + 1} contains CG- key literal`);
      }
    });
  }
}

// 2. Placeholder / fabricated tx or signature guard
const placeholderTargets = ['src', 'app', 'components', 'proxy'];
const forbiddenPatterns = [
  { name: 'Lorem ipsum', re: /lorem\s+ipsum/i },
  { name: 'TBD', re: /\bTBD\b/ },
  { name: 'fake_tx', re: /fake_tx/i },
  { name: 'mock_signature', re: /mock_signature/i },
  { name: 'placeholder_key', re: /placeholder_key/i },
];

for (const target of placeholderTargets) {
  for (const filePath of walkFiles(target)) {
    const rel = path.relative(ROOT, filePath);
    const content = fs.readFileSync(filePath, 'utf8');
    for (const pattern of forbiddenPatterns) {
      if (pattern.re.test(content)) {
        violations.push(`[PLACEHOLDER] ${rel} contains forbidden marker "${pattern.name}"`);
      }
    }
  }
}

// 3. Mandatory CoinGecko attribution check in src/ and proxy/
const ATTRIBUTION = 'Data by CoinGecko API';
for (const requiredDir of ['src', 'proxy']) {
  const files = walkFiles(requiredDir);
  const hasAttribution = files.some((f) => fs.readFileSync(f, 'utf8').includes(ATTRIBUTION));
  if (!hasAttribution) {
    violations.push(`[ATTRIBUTION] Missing "${ATTRIBUTION}" in ${requiredDir}/`);
  }
}

if (violations.length > 0) {
  console.error('Truth & Security Guard FAILED:');
  for (const v of violations) {
    console.error(`  - ${v}`);
  }
  process.exit(1);
}

console.log('Truth & Security Guard PASSED (0 violations; CoinGecko attribution verified).');
process.exit(0);
