// The sample data is fictional and well-formed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { validateBusiness } from '../src/core/business.js';
import { parseLocal } from '../src/core/util.js';
import { REPO_ROOT, allBundles, listFiles, readRepoFile } from './helpers.js';
import { loadManifest } from '../src/node/data.js';

const EXPECTED = {
  'brightline-hair-studio': 'Brightline Hair Studio',
  'sharp-corner-barbers': 'Sharp Corner Barbers',
  'northfield-heating-cooling': 'Northfield Heating & Cooling',
  'casa-lumbre-taqueria': 'Casa Lumbre Taqueria',
  'lantern-nail-lounge': 'Lantern Nail Lounge',
  'hartwell-hardware': 'Hartwell Hardware',
};

test('all six fictional business profiles are present and valid', () => {
  const bundles = allBundles();
  assert.deepEqual(Object.fromEntries(bundles.map((b) => [b.business.id, b.business.name])), EXPECTED);
  for (const { business } of bundles) assert.deepEqual(validateBusiness(business), [], business.id);
});

test('every phone number and email in the repository is in the fictional ranges', () => {
  const files = [...listFiles('data'), ...listFiles('tests/fixtures'), ...listFiles('app'), ...listFiles('src'), ...listFiles('examples'), 'README.md']
    .filter((f) => existsSync(join(REPO_ROOT, f)));
  for (const file of files) {
    const text = readRepoFile(file);
    for (const m of text.matchAll(/(?<![\d-])(?:\(\d{3}\)\s?|\d{3}[-.\s])?\d{3}[-.\s]\d{4}(?![\d-])/g)) {
      if (/^\d{4}[-.\s]\d{4}$/.test(m[0])) continue;
      assert.match(m[0], /555[-.\s]01\d\d$/, `${file}: ${m[0]} is outside 555-0100..0199`);
    }
    for (const m of text.matchAll(/[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g)) {
      if (['nemogrowth.com', 'anthropic.com'].includes(m[1])) continue;
      assert.equal(m[1], 'example.com', `${file}: ${m[0]}`);
    }
  }
});

test('the manifest points at real files and inbox messages are well-formed', () => {
  const manifest = loadManifest();
  assert.equal(manifest.fictional, true);
  assert.ok(parseLocal(manifest.demoNow));
  for (const entry of manifest.businesses) {
    assert.ok(existsSync(join(REPO_ROOT, 'data', entry.profile)));
    assert.ok(existsSync(join(REPO_ROOT, 'data', entry.inbox)));
  }
  const ids = new Set();
  for (const { inbox } of allBundles()) {
    assert.ok(inbox.length >= 7);
    for (const message of inbox) {
      assert.ok(!ids.has(message.id), `duplicate id ${message.id}`);
      ids.add(message.id);
      assert.ok(parseLocal(message.receivedAt), `${message.id} has a bad receivedAt`);
      assert.ok(message.text.length > 10);
    }
  }
});
