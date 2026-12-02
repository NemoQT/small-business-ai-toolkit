// Node-only data loading for the CLI, scripts and tests. The browser app loads the
// same files over HTTP from the same origin; the core modules never touch the file system.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DATA_DIR = join(REPO_ROOT, 'data');

export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

export function readDataText(relativePath) {
  return readFileSync(join(DATA_DIR, relativePath), 'utf8');
}

export function readDataJson(relativePath) {
  return JSON.parse(readDataText(relativePath));
}

export function loadManifest() {
  return readDataJson('manifest.json');
}

export function loadBusinesses() {
  return loadManifest().businesses.map((entry) => readDataJson(entry.profile));
}

export function businessesById() {
  return Object.fromEntries(loadBusinesses().map((b) => [b.id, b]));
}

/** Resolve an id or unique prefix ("northfield") to a manifest entry. */
export function resolveBusinessEntry(idOrPrefix) {
  const manifest = loadManifest();
  const wanted = String(idOrPrefix ?? manifest.defaultBusiness).toLowerCase();
  const exact = manifest.businesses.find((b) => b.id === wanted);
  if (exact) return exact;
  const matches = manifest.businesses.filter((b) => b.id.startsWith(wanted));
  if (matches.length === 1) return matches[0];
  const ids = manifest.businesses.map((b) => b.id).join(', ');
  if (matches.length > 1) throw new UsageError(`"${idOrPrefix}" matches more than one business. Use one of: ${ids}`);
  throw new UsageError(`Unknown business "${idOrPrefix}". Use one of: ${ids}`);
}

/** Everything the toolkit knows about one business, loaded from data/. */
export function loadBusinessBundle(idOrPrefix) {
  const manifest = loadManifest();
  const entry = resolveBusinessEntry(idOrPrefix);
  const business = readDataJson(entry.profile);
  return {
    business,
    inbox: entry.inbox ? readDataJson(entry.inbox).messages : [],
    demoNow: manifest.demoNow,
  };
}

export function readUserFile(path) {
  const full = resolve(path);
  if (!existsSync(full)) throw new Error(`File not found: ${path}`);
  return readFileSync(full, 'utf8');
}
