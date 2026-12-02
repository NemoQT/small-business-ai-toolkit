import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PRIVACY_REMINDER, PROMPT_TASKS, buildPrompt, promptForCalendar, promptForFollowUp, promptForInquiry, promptForPost, promptForSeasonal,
} from '../src/core/prompts.js';
import { planFollowUps } from '../src/core/followups.js';
import { buildContentCalendar, seasonalPromotions } from '../src/core/marketing.js';
import { formatServicePrice } from '../src/core/business.js';
import { DEMO_NOW, allBundles, bundle } from './helpers.js';

const brightline = bundle('brightline-hair-studio');
const PII = 'Hi, I am at 18 Birch Lane. Email jordan.p@example.com, phone 732-555-0187, card 4111 1111 1111 1111, SSN 123-45-6789.';
const RAW_VALUES = ['18 Birch Lane', 'jordan.p@example.com', '732-555-0187', '4111 1111 1111 1111', '123-45-6789'];

test('every prompt task builds with context, output format, checklist and privacy reminder', () => {
  for (const task of Object.keys(PROMPT_TASKS)) {
    const p = buildPrompt(task, { business: brightline.business, input: 'Saturday morning, please', notes: ['A note'], draft: 'A draft' });
    assert.equal(p.task, task);
    for (const section of ['BUSINESS CONTEXT', 'WHAT TO PRODUCE', 'RULES', 'CHECK BEFORE USING', 'PRIVACY']) {
      assert.ok(p.text.includes(section), `${task} is missing ${section}`);
    }
    assert.ok(p.text.includes(PRIVACY_REMINDER));
    assert.ok(p.checklist.length >= 4);
    for (const item of p.checklist) assert.ok(p.text.includes(`- [ ] ${item}`));
  }
});

test('prompts never contain raw personal data from the input, notes or draft', () => {
  for (const task of Object.keys(PROMPT_TASKS)) {
    const p = buildPrompt(task, { business: brightline.business, input: PII, notes: [PII], draft: PII });
    for (const value of RAW_VALUES) assert.ok(!p.text.includes(value), `${task} leaked ${value}`);
    assert.equal(p.redaction.counts.email, 3);
    assert.match(p.text, /\[EMAIL_1\]/);
  }
});

test('prompts list only profile prices and keep the business contact details', () => {
  const p = buildPrompt('inquiry-reply', { business: brightline.business, input: 'How much?' });
  for (const service of brightline.business.services) assert.ok(p.text.includes(formatServicePrice(service)));
  assert.ok(p.text.includes(brightline.business.phone), "the business's own public phone stays");
  assert.match(p.text, /Do not invent prices/);
});

test('inquiry prompts swap the customer name for a placeholder and carry the classification', () => {
  const inquiry = brightline.inbox.find((m) => m.id === 'bl-01');
  const p = promptForInquiry(inquiry, brightline.business, { now: DEMO_NOW });
  assert.match(p.text, /Hi \[CUSTOMER_NAME\],/);
  assert.match(p.text, /Rule-based category: Booking request/);
  assert.ok(!p.text.includes('732-555-0187'));
  assert.ok(!p.text.includes('DRAFT — awaiting your approval'), 'the internal marker is stripped from the starting draft');
});

test('no customer phone number appears in any inquiry prompt for any business', () => {
  for (const { business, inbox } of allBundles()) {
    const own = [business.phone, business.emergency?.phone].filter(Boolean);
    for (const inquiry of inbox) {
      const text = promptForInquiry(inquiry, business, { now: DEMO_NOW }).text;
      const numbers = text.match(/\d{3}-555-01\d\d/g) ?? [];
      for (const n of numbers) assert.ok(own.includes(n), `${inquiry.id}: customer number ${n} in prompt`);
    }
  }
});

test('follow-up, calendar, post and seasonal prompts build from toolkit output', () => {
  const { business, inbox } = brightline;
  const plan = planFollowUps(inbox, business, { now: DEMO_NOW });
  assert.match(promptForFollowUp(plan.tasks[0], business).text, /Hi \[CUSTOMER_NAME\],/);
  const cal = buildContentCalendar(business, { start: '2026-12-07', weeks: 2 });
  assert.match(promptForCalendar(cal, business).text, /Seasonal moments in range: .*Holiday season/);
  assert.match(promptForPost(cal.entries[0], business).text, /Channel: /);
  const seasonal = promptForSeasonal(seasonalPromotions(business, { year: 2026, month: 12 }), business, { label: 'December' });
  assert.match(seasonal.text, /Do not state discount percentages/);
});

test('unknown tasks and a missing business are refused', () => {
  assert.throws(() => buildPrompt('write-my-taxes', { business: brightline.business }), /Unknown prompt task/);
  assert.throws(() => buildPrompt('inquiry-reply', {}), /business profile is required/);
});
