// Static checks of the browser app and the local server. No browser needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createStaticServer } from '../scripts/serve.js';
import { buildExamples } from '../scripts/generate-examples.js';
import { REPO_ROOT, readRepoFile } from './helpers.js';

const html = readRepoFile('app/index.html');
const appJs = readRepoFile('app/app.js');

test('the app page has the banner, a strict CSP and the three tabs', () => {
  assert.ok(html.includes('Demonstration with fictional data. Nothing is sent anywhere. Drafts need your review.'));
  assert.match(html, /Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self';/);
  for (const tab of ['Inquiries', 'Follow-ups', 'Marketing']) assert.match(html, new RegExp(`role="tab"[^>]*>${tab}`));
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<select id="business-select"/);
});

test('the app loads no external scripts, styles or fonts', () => {
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const url = m[1];
    if (url.startsWith('data:') || url.startsWith('./') || url.startsWith('#')) continue;
    assert.match(url, /^https:\/\/(github\.com\/NemoQT|nemogrowth\.com)/, `unexpected external reference ${url}`);
  }
  // The SVG namespace identifier is a name, not a request; any other URL would be a finding.
  const urls = appJs.replace("'http://www.w3.org/2000/svg'", '').match(/https?:\/\/\S+/g) ?? [];
  assert.deepEqual(urls, [], 'app.js should contain no URLs');
});

test('every module the app imports exists, and the root page redirects to the app', () => {
  const imports = [...appJs.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
  assert.ok(imports.length >= 5);
  for (const spec of imports) {
    const target = resolve(join(REPO_ROOT, 'app'), spec);
    assert.ok(existsSync(target), `${spec} does not exist`);
    assert.ok(target.startsWith(join(REPO_ROOT, 'src', 'core')), `${spec} is outside src/core`);
  }
  const root = readRepoFile('index.html');
  assert.match(root, /http-equiv="refresh" content="0; url=\.\/app\/"/);
  assert.match(root, /href="\.\/app\/"/);
});

test('every output in the app has a "Copy ChatGPT prompt" control', () => {
  assert.match(appJs, /function promptControls\(buildPrompt, label = 'Copy ChatGPT prompt'\)/);
  for (const builder of ['promptForInquiry', 'promptForFollowUp', 'promptForCalendar', 'promptForPost', 'promptForSeasonal']) {
    assert.match(appJs, new RegExp(`promptControls\\(\\(\\) => ${builder}\\(`), `${builder} is not wired to a button`);
  }
});

test('the local server serves the app with correct types and refuses path traversal', async () => {
  const server = createStaticServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { address, port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    assert.equal(address, '127.0.0.1');
    const cases = [
      ['/app/', 200, 'text/html'],
      ['/app/app.js', 200, 'text/javascript'],
      ['/app/styles.css', 200, 'text/css'],
      ['/src/core/inquiries.js', 200, 'text/javascript'],
      ['/data/manifest.json', 200, 'application/json'],
      ['/missing.js', 404, 'text/plain'],
      ['/..%2f..%2fpackage.json', 404, 'text/plain'],
    ];
    for (const [path, status, type] of cases) {
      const res = await fetch(base + path);
      assert.equal(res.status, status, path);
      assert.ok(res.headers.get('content-type').startsWith(type), `${path}: ${res.headers.get('content-type')}`);
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
      await res.arrayBuffer();
    }
    const redirect = await fetch(`${base}/app`, { redirect: 'manual' });
    assert.equal(redirect.status, 301);
    assert.equal(redirect.headers.get('location'), '/app/');
    const post = await fetch(`${base}/app/`, { method: 'POST' });
    assert.equal(post.status, 405);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('the committed examples match what the code generates today', () => {
  for (const [relative, content] of buildExamples()) {
    const path = join(REPO_ROOT, relative);
    assert.ok(existsSync(path), `${relative} is missing; run node scripts/generate-examples.js`);
    assert.equal(readRepoFile(relative).replace(/\r\n/g, '\n'), content, `${relative} is out of date; run node scripts/generate-examples.js`);
  }
  assert.ok(existsSync(dirname(join(REPO_ROOT, 'examples', 'README.md'))));
});
