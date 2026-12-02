import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeRedaction, luhnValid, redact } from '../src/core/privacy.js';

test('emails and phone numbers in common US formats are redacted', () => {
  const text = 'Email jo.r@example.com or call (732) 555-0101, 732-555-0102, 732.555.0103, +1 732 555 0104 or 555-0105.';
  const r = redact(text);
  assert.equal(r.counts.email, 1);
  assert.equal(r.counts.phone, 5);
  for (const value of ['jo.r@example.com', '555-0101', '555-0102', '555.0103', '555 0104', '555-0105']) {
    assert.ok(!r.text.includes(value), `${value} survived redaction`);
  }
});

test('Luhn check accepts valid card numbers and rejects others', () => {
  assert.equal(luhnValid('4111 1111 1111 1111'), true);
  assert.equal(luhnValid('5555-5555-5555-4444'), true);
  assert.equal(luhnValid('4111 1111 1111 1112'), false);
  assert.equal(luhnValid('1234'), false);
});

test('card-like numbers are redacted only when they pass the Luhn check', () => {
  const valid = redact('Card 4111 1111 1111 1111 exp 09/28');
  assert.equal(valid.counts.card, 1);
  assert.match(valid.text, /\[CARD_1\]/);
  const invalid = redact('Order number 4111 1111 1111 1112 shipped');
  assert.equal(invalid.counts.card, undefined);
  assert.match(invalid.text, /4111 1111 1111 1112/);
});

test('Social Security numbers are redacted, including bare digits after "SSN"', () => {
  const r = redact('My SSN is 123-45-6789. Spouse SSN: 219099999.');
  assert.equal(r.counts.ssn, 2);
  assert.ok(!r.text.includes('123-45-6789'));
  assert.ok(!r.text.includes('219099999'));
});

test('street addresses are redacted on a best-effort basis', () => {
  const r = redact("We're at 18 Birch Lane, Wrenfield. Deliver to 52 Cedar Court Apt 4B tomorrow.");
  assert.equal(r.counts.address, 2);
  assert.ok(!r.text.includes('Birch Lane'));
  assert.ok(!r.text.includes('Cedar Court'));
});

test('the report says what was removed without repeating any value', () => {
  const original = 'Reach me at sam@example.com or 732-555-0177. Card 4111 1111 1111 1111.';
  const r = redact(original);
  const reportText = JSON.stringify({ items: r.items, counts: r.counts });
  for (const value of ['sam@example.com', '732-555-0177', '4111']) assert.ok(!reportText.includes(value));
  assert.equal(r.total, 3);
  assert.equal(describeRedaction(r), 'Replaced 1 email address, 1 phone number and 1 payment card number with placeholders.');
});

test('the same value always gets the same placeholder', () => {
  const r = redact('Call 732-555-0110. Again: 732-555-0110. Or 732-555-0111.');
  assert.equal((r.text.match(/\[PHONE_1\]/g) ?? []).length, 2);
  assert.match(r.text, /\[PHONE_2\]/);
});

test('allowed public values stay, and ordinary text is left alone', () => {
  const r = redact('Our shop line is 732-555-0110, at 41 Elm Street, Suite 2.', { allow: ['732-555-0110', '41 Elm Street, Suite 2, Wrenfield, NJ'] });
  assert.equal(r.total, 0);
  const plain = 'A haircut is $65 on 2026-12-01; we close at 7:00 PM on Dec 11 for 25 guests.';
  assert.equal(redact(plain).text, plain);
  assert.equal(describeRedaction(redact(plain)), 'No personal data detected.');
});
