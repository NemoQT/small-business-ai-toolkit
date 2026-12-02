import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CHANNELS, DRAFT_LABEL, US_MOMENTS, buildContentCalendar, draftSocialPost, marketingIdeas, momentsInRange, seasonalPromotions,
} from '../src/core/marketing.js';
import { allowedPriceAmounts, dollarAmountsIn } from '../src/core/business.js';
import { formatDate } from '../src/core/util.js';
import { allBundles, bundle } from './helpers.js';

const brightline = bundle('brightline-hair-studio').business;
const casa = bundle('casa-lumbre-taqueria').business;

test('the calendar is deterministic for a seed and changes with a different seed', () => {
  const a = buildContentCalendar(brightline, { start: '2026-12-07', weeks: 4 });
  const b = buildContentCalendar(brightline, { start: '2026-12-07', weeks: 4 });
  const c = buildContentCalendar(brightline, { start: '2026-12-07', weeks: 4, seed: 'another seed' });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.entries.map((e) => e.text), c.entries.map((e) => e.text));
});

test('the calendar has the requested size, starts on a Monday and stays in range', () => {
  const cal = buildContentCalendar(brightline, { start: '2026-12-02', weeks: 3, postsPerWeek: 2, channels: ['instagram', 'email'] });
  assert.equal(cal.start, '2026-12-07', 'Wednesday start moves to the next Monday');
  assert.equal(cal.end, '2026-12-27');
  assert.equal(cal.entries.length, 6);
  for (const entry of cal.entries) {
    assert.ok(entry.date >= cal.start && entry.date <= cal.end);
    assert.ok(['instagram', 'email'].includes(entry.channel));
    assert.equal(entry.status, 'draft');
  }
  assert.deepEqual([...new Set(cal.entries.map((e) => e.day))], ['Tuesday', 'Thursday']);
});

test('US seasonal moments land on the right 2026 and 2027 dates', () => {
  const on = (id, year) => formatDate(US_MOMENTS.find((m) => m.id === id).date(year));
  assert.equal(on('thanksgiving', 2026), '2026-11-26');
  assert.equal(on('small-business-saturday', 2026), '2026-11-28');
  assert.equal(on('labor-day', 2026), '2026-09-07');
  assert.equal(on('memorial-day', 2026), '2026-05-25');
  assert.equal(on('mothers-day', 2027), '2027-05-09');
  assert.equal(on('dst-end', 2026), '2026-11-01');
});

test('moments are filtered by business type', () => {
  const restaurant = momentsInRange('restaurant', '2026-05-01', '2026-05-31').map((m) => m.id);
  const hvac = momentsInRange('home-services', '2026-05-01', '2026-05-31').map((m) => m.id);
  assert.ok(restaurant.includes('cinco-de-mayo'));
  assert.ok(!hvac.includes('cinco-de-mayo'));
  assert.ok(hvac.includes('memorial-day'), '"all" moments apply to everyone');
});

test('a seasonal post is scheduled when a moment falls in the calendar', () => {
  const cal = buildContentCalendar(casa, { start: '2026-12-07', weeks: 3 });
  const seasonal = cal.entries.filter((e) => e.pillar === 'seasonal');
  assert.ok(seasonal.length >= 1);
  assert.ok(seasonal.some((e) => /Christmas|Holiday/.test(e.topic)));
  assert.ok(seasonal.every((e) => e.notes.some((n) => /holiday hours/.test(n))));
});

test('post drafts only show prices from the profile, for every business', () => {
  for (const { business } of allBundles()) {
    const allowed = allowedPriceAmounts(business);
    const cal = buildContentCalendar(business, { start: '2026-01-05', weeks: 12, postsPerWeek: 5, channels: Object.keys(CHANNELS) });
    for (const entry of cal.entries) {
      for (const amount of dollarAmountsIn(entry.text)) assert.ok(allowed.has(amount), `${business.id}: $${amount}`);
    }
  }
});

test('single post drafts are labeled as drafts and follow the channel format', () => {
  const insta = draftSocialPost(brightline, { channel: 'instagram', pillar: 'tip' });
  assert.equal(insta.label, DRAFT_LABEL);
  assert.match(insta.text, /#Wrenfield/);
  const email = draftSocialPost(brightline, { channel: 'email', pillar: 'faq' });
  assert.match(email.text, /^Subject: /);
  assert.throws(() => draftSocialPost(brightline, { channel: 'fax' }), /Unknown channel/);
});

test('seasonal promotion ideas commit to nothing and invent no numbers', () => {
  const ideas = seasonalPromotions(casa, { year: 2026, month: 12 });
  assert.ok(ideas.length >= 3);
  for (const idea of ideas) {
    assert.doesNotMatch(idea.idea, /\d+\s?%|\$\d/);
    assert.ok(idea.checks.some((c) => /margins/.test(c)));
  }
  assert.throws(() => seasonalPromotions(casa, { year: 2026, month: 13 }), /month/);
});

test('marketing ideas suit the business type and invalid calendar options are refused', () => {
  assert.ok(marketingIdeas(casa).some((i) => /catering/i.test(i.idea)));
  assert.ok(!marketingIdeas(brightline).some((i) => /catering/i.test(i.idea)));
  assert.throws(() => buildContentCalendar(brightline, { weeks: 2 }), /start date/);
  assert.throws(() => buildContentCalendar(brightline, { start: '2026-12-07', weeks: 0 }), /weeks/);
  assert.throws(() => buildContentCalendar(brightline, { start: '2026-12-07', channels: ['tiktok'] }), /Unknown channel/);
});
