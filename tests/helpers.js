// Shared test helpers (not a test file itself).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, loadBusinessBundle, loadManifest } from '../src/node/data.js';

export { REPO_ROOT };

export const DEMO_NOW = '2026-12-01T09:30';

export function allBundles() {
  return loadManifest().businesses.map((entry) => loadBusinessBundle(entry.id));
}

export function bundle(id) {
  return loadBusinessBundle(id);
}

export function businessesById() {
  return Object.fromEntries(allBundles().map((b) => [b.business.id, b.business]));
}

export function fixture() {
  return JSON.parse(readFileSync(join(REPO_ROOT, 'tests', 'fixtures', 'labeled-inquiries.json'), 'utf8')).examples;
}

export function readRepoFile(relative) {
  return readFileSync(join(REPO_ROOT, relative), 'utf8');
}

/** All files under a repo folder, as relative paths with forward slashes. */
export function listFiles(relativeDir, extension) {
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(join(REPO_ROOT, dir))) {
      const rel = `${dir}/${name}`;
      if (statSync(join(REPO_ROOT, rel)).isDirectory()) walk(rel);
      else if (!extension || rel.endsWith(extension)) out.push(rel);
    }
  };
  walk(relativeDir);
  return out;
}
