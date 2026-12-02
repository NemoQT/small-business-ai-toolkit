// The optional AI module. fetch is always stubbed: these tests never touch the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_DEFAULTS, AI_DRAFT_LABEL, AI_ENDPOINT, AiNotConfiguredError, AiRequestError, extractOutputText, generateAiDraft, resolveAiConfig,
} from '../src/core/ai.js';
import { bundle, readRepoFile } from './helpers.js';

const business = bundle('brightline-hair-studio').business;
const KEY = 'test-key-not-real-000000000000';
const ENV = { OPENAI_API_KEY: KEY, SBT_MODEL: 'example-model-name' };

function stubFetch(response) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    if (response instanceof Error) throw response;
    return response;
  };
  fn.calls = calls;
  return fn;
}

const okResponse = (body) => ({ ok: true, status: 200, json: async () => body });

test('AI is disabled by default', () => {
  assert.equal(AI_DEFAULTS.enabled, false);
  const config = resolveAiConfig();
  assert.equal(config.enabled, false);
  assert.equal(config.missing.length, 3);
  assert.equal(config.model, null);
});

test('without --ai, a key and a model, no request is made', async () => {
  const fetchImpl = stubFetch(okResponse({ output_text: 'x' }));
  await assert.rejects(generateAiDraft({ prompt: 'hi', env: ENV, fetchImpl }), AiNotConfiguredError);
  await assert.rejects(generateAiDraft({ prompt: 'hi', aiFlag: true, env: { OPENAI_API_KEY: KEY }, fetchImpl }), /SBT_MODEL/);
  await assert.rejects(generateAiDraft({ prompt: 'hi', aiFlag: true, env: { SBT_MODEL: 'm' }, fetchImpl }), /OPENAI_API_KEY/);
  assert.equal(fetchImpl.calls.length, 0);
});

test('happy path sends only redacted text to the Responses API and labels the result', async () => {
  const fetchImpl = stubFetch(okResponse({
    output: [{ type: 'message', content: [{ type: 'output_text', text: 'Hi [CUSTOMER_NAME], thanks for asking.' }] }],
  }));
  const result = await generateAiDraft({
    prompt: 'Customer jordan.p@example.com (732-555-0187) asks about prices. Our phone is 732-555-0110.',
    business, aiFlag: true, env: ENV, fetchImpl,
  });
  assert.equal(fetchImpl.calls.length, 1);
  const { url, init } = fetchImpl.calls[0];
  assert.equal(url, AI_ENDPOINT);
  assert.equal(init.method, 'POST');
  assert.equal(init.headers.Authorization, `Bearer ${KEY}`);
  const body = JSON.parse(init.body);
  assert.equal(body.model, 'example-model-name');
  assert.equal(body.store, false);
  assert.ok(!body.input.includes('jordan.p@example.com'));
  assert.ok(!body.input.includes('732-555-0187'));
  assert.ok(body.input.includes('732-555-0110'), "the business's own number may stay");
  assert.equal(result.label, AI_DRAFT_LABEL);
  assert.equal(result.status, 'draft');
  assert.equal(result.text, 'Hi [CUSTOMER_NAME], thanks for asking.');
  assert.ok(!JSON.stringify(result).includes(KEY), 'the key never appears in the result');
});

test('API errors are reported without exposing the key', async () => {
  const fetchImpl = stubFetch({ ok: false, status: 401, json: async () => ({ error: { message: `Incorrect API key provided: ${KEY}` } }) });
  await assert.rejects(generateAiDraft({ prompt: 'hi', aiFlag: true, env: ENV, fetchImpl }), (error) => {
    assert.ok(error instanceof AiRequestError);
    assert.equal(error.status, 401);
    assert.ok(!error.message.includes(KEY));
    assert.match(error.message, /\[key hidden\]/);
    return true;
  });
  const offline = stubFetch(new Error('getaddrinfo ENOTFOUND'));
  await assert.rejects(generateAiDraft({ prompt: 'hi', aiFlag: true, env: ENV, fetchImpl: offline }), /Could not reach the OpenAI API/);
});

test('output text is read from either response shape', () => {
  assert.equal(extractOutputText({ output_text: 'direct' }), 'direct');
  assert.equal(extractOutputText({ output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: 'a' }, { type: 'output_text', text: 'b' }] }] }), 'a\nb');
  assert.equal(extractOutputText({}), '');
});

test('no model name is hard-coded and the browser app never imports the AI module', () => {
  const source = readRepoFile('src/core/ai.js');
  assert.doesNotMatch(source, /['"`](gpt-[\w.-]+|o\d(-mini|-pro)?|chatgpt-[\w.-]+|text-davinci[\w-]*)['"`]/i);
  assert.doesNotMatch(readRepoFile('app/app.js'), /core\/ai\.js/);
});
