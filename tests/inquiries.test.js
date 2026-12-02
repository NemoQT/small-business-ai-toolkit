import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CATEGORIES, DRAFT_MARKER, classifyInquiry, detectCustomerName, draftReply, evaluateClassifier, triageInbox,
} from '../src/core/inquiries.js';
import { allowedPriceAmounts, dollarAmountsIn } from '../src/core/business.js';
import { DEMO_NOW, allBundles, bundle, businessesById, fixture } from './helpers.js';

const brightline = bundle('brightline-hair-studio').business;
const northfield = bundle('northfield-heating-cooling').business;
const hartwell = bundle('hartwell-hardware').business;
const casa = bundle('casa-lumbre-taqueria').business;

const codes = (c) => c.humanReasons.map((r) => r.code);

test('classifier accuracy on the labeled fixture is at least 90%', (t) => {
  const examples = fixture();
  const result = evaluateClassifier(examples, businessesById());
  t.diagnostic(`accuracy ${result.correct}/${result.total} = ${(result.accuracy * 100).toFixed(1)}%`);
  for (const miss of result.misses) t.diagnostic(`miss: expected ${miss.label}, got ${miss.predicted}: "${miss.text}"`);
  assert.ok(examples.length >= 80, 'fixture should have at least 80 labeled messages');
  assert.ok(result.accuracy >= 0.9, `accuracy ${result.accuracy} is below 0.9`);
});

test('every category is covered by the fixture and recalled at 80% or better', () => {
  const result = evaluateClassifier(fixture(), businessesById());
  for (const category of Object.keys(CATEGORIES)) {
    const { total, correct } = result.perCategory[category];
    assert.ok(total >= 10, `${category} has only ${total} examples`);
    assert.ok(correct / total >= 0.8, `${category} recall ${correct}/${total}`);
  }
});

test('classification returns the matched signals with the text that matched', () => {
  const c = classifyInquiry('How much is a blowout on Saturday?', { business: brightline });
  assert.equal(c.category, 'pricing');
  const howMuch = c.signals.find((s) => s.rule === 'how-much');
  assert.ok(howMuch, 'expected the "how much" rule to fire');
  assert.equal(howMuch.matched, 'how much');
  assert.equal(howMuch.category, 'pricing');
  assert.ok(c.signals.some((s) => s.rule === 'day-mention' && s.matched === 'saturday'));
  assert.deepEqual(c.servicesMentioned, ['Blowout']);
});

test('complaints and refund requests need a person and are high priority', () => {
  const c = classifyInquiry('The color came out uneven and I am really disappointed. I want a refund.', { business: brightline });
  assert.equal(c.category, 'complaint');
  assert.equal(c.needsHuman, true);
  assert.ok(codes(c).includes('complaint'));
  assert.ok(codes(c).includes('refund'));
  assert.equal(c.priority, 'high');
});

test('emergencies and gas smells are urgent and need a person', () => {
  const noHeat = classifyInquiry('Our furnace stopped working and the house is at 52 degrees.', { business: northfield });
  assert.equal(noHeat.category, 'emergency');
  assert.equal(noHeat.priority, 'urgent');
  assert.ok(codes(noHeat).includes('emergency'));

  const gas = classifyInquiry('I smell gas near the water heater.', { business: hartwell });
  assert.equal(gas.priority, 'urgent');
  assert.ok(codes(gas).includes('safety'), 'gas is a safety flag even for a store');
});

test('health, allergy and legal mentions are flagged for a person', () => {
  assert.ok(codes(classifyInquiry('My skin is red and swollen after my manicure.', { business: brightline })).includes('health'));
  assert.ok(codes(classifyInquiry('My daughter has a nut allergy, what can she eat?', { business: casa })).includes('allergy'));
  const legal = classifyInquiry('If this is not fixed I am calling my lawyer.', { business: northfield });
  assert.ok(codes(legal).includes('legal'));
  assert.equal(legal.priority, 'high');
});

test('low-confidence, card numbers, Spanish and unlisted services are flagged', () => {
  assert.ok(codes(classifyInquiry('ok thanks', { business: brightline })).includes('low-confidence'));
  assert.ok(codes(classifyInquiry('Here is my card 4111 1111 1111 1111 for the deposit', { business: casa })).includes('sensitive-data'));
  assert.ok(codes(classifyInquiry('Hola, ¿tienen opciones vegetarianas? Gracias', { business: casa })).includes('language'));
  assert.ok(codes(classifyInquiry('How much for laser hair removal?', { business: brightline })).includes('unknown-item'));
});

test('a routine booking request raises no flags', () => {
  const c = classifyInquiry("I'd like to book a men's haircut on Wednesday at 3pm.", { business: brightline });
  assert.equal(c.category, 'booking');
  assert.equal(c.needsHuman, false);
  assert.deepEqual(c.humanReasons, []);
});

test('"urgent" is not an emergency for a business without an emergency service', () => {
  const salon = classifyInquiry('Any chance of an urgent appointment today for a blowout?', { business: brightline });
  assert.equal(salon.category, 'booking');
  const store = classifyInquiry('Do you sell smoke detectors and carbon monoxide alarms?', { business: hartwell });
  assert.notEqual(store.category, 'emergency');
  assert.ok(!codes(store).includes('safety'));
});

test('every reply is a draft that ends with the approval marker', () => {
  for (const { business, inbox } of allBundles()) {
    for (const inquiry of inbox) {
      const reply = draftReply(inquiry, business, { now: DEMO_NOW });
      assert.equal(reply.status, 'draft');
      assert.equal(reply.requiresApproval, true);
      assert.ok(reply.body.endsWith(DRAFT_MARKER), `${inquiry.id} does not end with the draft marker`);
    }
  }
});

test('replies never contain a price that is not in the business profile', () => {
  const messages = [...fixture().map((e) => e.text), ...allBundles().flatMap((b) => b.inbox.map((m) => m.text)),
    'I paid $412 for the last repair and saw $19.99 haircuts advertised. What are your prices?'];
  let checked = 0;
  for (const { business } of allBundles()) {
    const allowed = allowedPriceAmounts(business);
    for (const text of messages) {
      const reply = draftReply({ text }, business, { now: DEMO_NOW });
      for (const amount of dollarAmountsIn(reply.body)) {
        assert.ok(allowed.has(amount), `${business.id} reply showed $${amount}, which is not in the profile`);
        checked += 1;
      }
      assert.ok(!reply.body.includes('$412') && !reply.body.includes('$19.99'));
    }
  }
  assert.ok(checked > 50, 'expected the replies to quote real profile prices');
});

test('pricing replies quote the profile price and refuse to guess unknown ones', () => {
  const known = draftReply({ text: 'How much is balayage?' }, brightline);
  assert.match(known.body, /balayage is from \$220/i);
  const unknown = draftReply({ text: 'How much for laser hair removal?' }, brightline);
  assert.match(unknown.body, /won't guess at a price/);
  assert.equal(dollarAmountsIn(unknown.body).length, 0);
});

test('hours and emergency replies use profile facts', () => {
  const hours = draftReply({ text: 'Are you open on Mondays?' }, brightline);
  assert.match(hours.body, /closed on Mondays/);
  const gas = draftReply({ text: 'I smell gas in the basement, can you come?' }, northfield);
  assert.ok(gas.body.includes(northfield.emergency.gasSafety));
  assert.ok(gas.body.includes(northfield.emergency.phone));
});

test('triage sorts urgent messages first and is deterministic', () => {
  const { business, inbox } = bundle('northfield-heating-cooling');
  const first = triageInbox(inbox, business, { now: DEMO_NOW });
  const second = triageInbox(inbox, business, { now: DEMO_NOW });
  assert.deepEqual(first, second);
  assert.equal(first.items[0].classification.priority, 'urgent');
  assert.equal(first.summary.total, inbox.length);
});

test('customer names are detected from common sign-offs', () => {
  assert.equal(detectCustomerName('Hi, this is Avery. I need to move my appointment.'), 'Avery');
  assert.equal(detectCustomerName('Can I book Saturday? Thanks, Jordan'), 'Jordan');
  assert.equal(detectCustomerName('Running late - Mateo'), 'Mateo');
  assert.equal(detectCustomerName('How much is a gel manicure?'), null);
});
