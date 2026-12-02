// CLI smoke tests: each command runs in a child process with no AI credentials in its environment.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { REPO_ROOT } from './helpers.js';

const CLI = join(REPO_ROOT, 'bin', 'sbt.js');

function run(...args) {
  const env = { ...process.env };
  delete env.OPENAI_API_KEY;
  delete env.SBT_MODEL;
  const result = spawnSync(process.execPath, [CLI, ...args], { cwd: REPO_ROOT, env, encoding: 'utf8', timeout: 30000 });
  return { code: result.status, out: result.stdout, err: result.stderr };
}

test('--help and no arguments print usage with every command', () => {
  for (const args of [['--help'], []]) {
    const { code, out } = run(...args);
    assert.equal(code, 0);
    assert.match(out, /Usage:/);
    for (const command of ['demo', 'inquiries', 'followups', 'marketing', 'prompt', 'businesses']) assert.ok(out.includes(command));
  }
  assert.match(run('--version').out, /^\d+\.\d+\.\d+\n$/);
});

test('businesses lists all six fictional businesses', () => {
  const { code, out } = run('businesses');
  assert.equal(code, 0);
  for (const id of ['brightline-hair-studio', 'sharp-corner-barbers', 'northfield-heating-cooling', 'casa-lumbre-taqueria', 'lantern-nail-lounge', 'hartwell-hardware']) {
    assert.ok(out.includes(id), `${id} missing`);
  }
});

test('demo runs end to end and says nothing was sent', () => {
  const { code, out, err } = run('demo');
  assert.equal(code, 0, err);
  assert.match(out, /Demonstration with fictional data\. Nothing is sent anywhere\. Drafts need your review\./);
  assert.match(out, /\*\*0 sent\*\*/);
  for (const step of ['Step 1', 'Step 2', 'Step 3', 'Step 4', 'Step 5', 'Step 6']) assert.ok(out.includes(step));
});

test('inquiries, followups and marketing run for a business given by prefix', () => {
  const inquiries = run('inquiries', '--business', 'northfield');
  assert.equal(inquiries.code, 0, inquiries.err);
  assert.match(inquiries.out, /Urgent: Emergency or urgent service/);
  const followups = run('followups', '-b', 'casa');
  assert.equal(followups.code, 0, followups.err);
  assert.match(followups.out, /Approval queue: \d+ drafts .* 0 sent\)/);
  const marketing = run('marketing', '-b', 'hartwell', '--weeks', '1');
  assert.equal(marketing.code, 0, marketing.err);
  assert.match(marketing.out, /3 draft posts/);
});

test('--format json produces parseable output', () => {
  const { code, out } = run('followups', '--format', 'json', '--business', 'lantern-nail-lounge');
  assert.equal(code, 0);
  const data = JSON.parse(out);
  assert.equal(data.business, 'lantern-nail-lounge');
  assert.ok(Array.isArray(data.tasks) && data.tasks.length > 0);
  assert.ok(data.queue.items.every((i) => i.status === 'draft' && i.sent === false));
});

test('prompt builds every task and redacts a typed message', () => {
  for (const task of ['inquiry-reply', 'follow-up', 'content-calendar', 'social-post', 'seasonal-ideas']) {
    const { code, out } = run('prompt', task, '--business', 'sharp');
    assert.equal(code, 0, `${task} failed`);
    assert.match(out, /CHECK BEFORE USING/);
  }
  const typed = run('prompt', 'inquiry-reply', '-m', 'Can I book a fade Saturday? Reach me at kai@example.com or 732-555-0198.');
  assert.equal(typed.code, 0);
  assert.ok(!typed.out.includes('kai@example.com') && !typed.out.includes('732-555-0198'));
  assert.match(typed.out, /\[EMAIL_1\]/);
});

test('usage errors exit with code 2 and a helpful message', () => {
  const cases = [
    [['launch'], /Unknown command/],
    [['inquiries', '--bogus'], /Unknown option/],
    [['inquiries', '--business', 'acme'], /Unknown business/],
    [['inquiries', '--format', 'xml'], /--format must be/],
    [['prompt'], /needs a task/],
    [['prompt', 'taxes'], /Unknown prompt task/],
    [['marketing', '--weeks', '40'], /--weeks must be/],
    [['inquiries', '--ai'], /--ai works only with the prompt command/],
  ];
  for (const [args, pattern] of cases) {
    const { code, err } = run(...args);
    assert.equal(code, 2, `${args.join(' ')} exited ${code}`);
    assert.match(err, pattern);
  }
});

test('prompt --ai without credentials exits 2 and points to the copy-ready prompt', () => {
  const { code, out, err } = run('prompt', 'inquiry-reply', '--ai');
  assert.equal(code, 2);
  assert.equal(out, '');
  assert.match(err, /Live AI mode is off/);
  assert.match(err, /OPENAI_API_KEY/);
  assert.match(err, /SBT_MODEL/);
});
