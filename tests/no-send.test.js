// Proves the toolkit has no way to send anything to customers or the outside world.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listFiles, readRepoFile } from './helpers.js';

const SOURCE_FILES = [...listFiles('src', '.js'), ...listFiles('app', '.js'), ...listFiles('bin', '.js')];

test('no exported function anywhere can send, deliver or post', async () => {
  const forbidden = /send|deliver|dispatch|transmit|email|sms|text(Message)?To|post(To|Message)|publish|notify/i;
  for (const file of listFiles('src', '.js')) {
    const mod = await import(new URL(`../${file}`, import.meta.url));
    for (const [name, value] of Object.entries(mod)) {
      if (typeof value === 'function') assert.ok(!forbidden.test(name), `${file} exports a function named ${name}`);
    }
  }
});

test('the source tree uses no messaging, mail or socket APIs', () => {
  const banned = [/nodemailer/i, /\bsmtp\b/i, /sendmail/i, /twilio/i, /sendBeacon/, /XMLHttpRequest/, /new WebSocket/, /EventSource/,
    /child_process/, /node:net\b/, /node:dgram/, /node:https?['"]/, /mailto:/i];
  for (const file of SOURCE_FILES) {
    const text = readRepoFile(file);
    for (const pattern of banned) assert.ok(!pattern.test(text), `${file} matches ${pattern}`);
  }
});

test('fetch is used only by the optional AI module and the app data loader', () => {
  for (const file of SOURCE_FILES) {
    const uses = (readRepoFile(file).match(/\bfetch\(/g) ?? []).length;
    if (file === 'src/core/ai.js') continue;
    if (file === 'app/app.js') {
      assert.equal(uses, 1, 'app.js should call fetch exactly once');
      assert.match(readRepoFile(file), /await fetch\(DATA_ROOT \+ path\)/);
      assert.match(readRepoFile(file), /const DATA_ROOT = '\.\.\/data\/';/);
      continue;
    }
    assert.equal(uses, 0, `${file} calls fetch`);
  }
});
