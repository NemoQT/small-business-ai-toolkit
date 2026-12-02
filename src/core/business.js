// Business profile helpers shared by every module.
// A profile (data/businesses/*.json) is the single source of facts: hours, services,
// prices, policies, FAQs and tone. Drafts may only state facts found here.

import {
  WEEKDAY_KEYS, WEEKDAY_NAMES, escapeRegExp, formatMoney, formatTime12, normalizeForMatch,
} from './util.js';

export const BUSINESS_TYPES = Object.freeze({
  'hair-salon': 'Hair salon',
  barbershop: 'Barbershop',
  'home-services': 'Heating and cooling contractor',
  restaurant: 'Restaurant',
  'nail-salon': 'Nail salon',
  retail: 'Independent hardware store',
});

const DAY_ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/** Opening interval for a weekday key, or null when closed. */
export function hoursFor(business, dayKey) {
  const entry = business.hours?.[dayKey];
  if (!entry || !entry.open || !entry.close) return null;
  return entry;
}

export function hoursTextFor(business, dayKey) {
  const entry = hoursFor(business, dayKey);
  return entry ? `${formatTime12(entry.open)} to ${formatTime12(entry.close)}` : 'Closed';
}

/** Monday-first list of { day, key, text }. */
export function weeklyHours(business) {
  return DAY_ORDER.map((key) => ({
    key,
    day: WEEKDAY_NAMES[WEEKDAY_KEYS.indexOf(key)],
    text: hoursTextFor(business, key),
  }));
}

/** Compact one-line summary such as "Tue–Wed 10:00 AM to 7:00 PM; Sat 9:00 AM to 5:00 PM; closed Sun, Mon". */
export function hoursSummary(business) {
  const rows = weeklyHours(business);
  const groups = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (last && last.text === row.text) last.days.push(row.day.slice(0, 3));
    else groups.push({ text: row.text, days: [row.day.slice(0, 3)] });
  }
  const open = groups.filter((g) => g.text !== 'Closed')
    .map((g) => `${g.days.length > 1 ? `${g.days[0]}–${g.days[g.days.length - 1]}` : g.days[0]} ${g.text}`);
  const closed = groups.filter((g) => g.text === 'Closed').flatMap((g) => g.days);
  return closed.length ? `${open.join('; ')}; closed ${closed.join(', ')}` : open.join('; ');
}

/** Human price text for a service, using only profile values. */
export function formatServicePrice(service) {
  const unit = service.unit ? ` ${service.unit}` : '';
  switch (service.priceType) {
    case 'fixed':
      return `${formatMoney(service.price)}${unit}`;
    case 'from':
      return `from ${formatMoney(service.price)}${unit}`;
    case 'free':
      return 'free';
    case 'quote':
      return service.priceNote || 'quoted individually';
    default:
      throw new Error(`Unknown priceType "${service.priceType}" on service "${service.name}"`);
  }
}

export function serviceLine(service) {
  const duration = service.durationMinutes ? ` (about ${service.durationMinutes} minutes)` : '';
  return `${service.name}: ${formatServicePrice(service)}${duration}`;
}

/**
 * Every dollar amount that appears anywhere in the profile. A draft may only show an
 * amount from this set; tests check every generated reply against it.
 */
export function allowedPriceAmounts(business) {
  const amounts = new Set();
  for (const service of business.services ?? []) {
    if (typeof service.price === 'number') amounts.add(service.price);
  }
  const text = JSON.stringify(business);
  for (const match of text.matchAll(/\$\s?(\d[\d,]*(?:\.\d{1,2})?)/g)) {
    amounts.add(Number(match[1].replace(/,/g, '')));
  }
  return amounts;
}

/** Dollar amounts found in a piece of text. */
export function dollarAmountsIn(text) {
  return [...String(text).matchAll(/\$\s?(\d[\d,]*(?:\.\d{1,2})?)/g)]
    .map((m) => Number(m[1].replace(/,/g, '')));
}

function keywordRegex(keyword) {
  const k = normalizeForMatch(keyword);
  return new RegExp(`(^|[^a-z0-9])${escapeRegExp(k)}(?=$|[^a-z0-9])`, 'g');
}

/**
 * Services the text mentions, by profile keywords. Longer keyword matches win where
 * they overlap a shorter one ("full highlights" beats "highlights").
 */
export function findServicesInText(business, text) {
  const norm = normalizeForMatch(text);
  const hits = [];
  for (const service of business.services ?? []) {
    const keywords = [service.name, ...(service.keywords ?? [])];
    for (const keyword of keywords) {
      const re = keywordRegex(keyword);
      for (const m of norm.matchAll(re)) {
        const start = m.index + m[1].length;
        hits.push({ service, start, end: start + normalizeForMatch(keyword).length });
      }
    }
  }
  hits.sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start);
  const taken = [];
  const found = [];
  for (const hit of hits) {
    const overlaps = taken.some((t) => hit.start < t.end && t.start < hit.end);
    if (overlaps) continue;
    taken.push(hit);
    if (!found.includes(hit.service)) found.push(hit.service);
  }
  return found;
}

/** FAQ entries whose keywords appear in the text. */
export function findFaqsInText(business, text) {
  const norm = normalizeForMatch(text);
  return (business.faqs ?? []).filter((faq) => (faq.keywords ?? [])
    .some((keyword) => keywordRegex(keyword).test(norm)));
}

/** Plain-text business context used by prompts and documents. Facts only. */
export function businessContextLines(business) {
  const lines = [
    `Business: ${business.name}. Type: ${business.typeLabel}.`,
    `Location: ${business.address}. Service area: ${business.serviceArea ?? 'in-store'}.`,
    `Phone: ${business.phone}. Email: ${business.email}.`,
    `Hours: ${hoursSummary(business)}.`,
  ];
  if (business.hoursNote) lines.push(`Hours note: ${business.hoursNote}`);
  if (business.booking?.method) lines.push(`How to book or order: ${business.booking.method}`);
  if (business.emergency?.offered) {
    lines.push(`Emergency line: ${business.emergency.phone} (${business.emergency.available}) for ${business.emergency.covers}.`);
  }
  lines.push('Services and prices (the only prices you may use):');
  for (const service of business.services ?? []) lines.push(`- ${serviceLine(service)}`);
  lines.push('Policies:');
  for (const [key, value] of Object.entries(business.policies ?? {})) lines.push(`- ${policyTitle(key)}: ${value}`);
  if (business.payment) lines.push(`Payment: ${business.payment}`);
  lines.push(`Tone: ${business.tone?.voice ?? ''}`);
  for (const rule of business.tone?.avoid ?? []) lines.push(`- Avoid: ${rule}`);
  return lines;
}

const POLICY_TITLES = {
  cancellation: 'Cancellation',
  lateArrival: 'Late arrival',
  refunds: 'Refunds and returns',
  deposits: 'Deposits',
  walkIns: 'Walk-ins',
  estimates: 'Estimates',
  reservations: 'Reservations',
  allergens: 'Allergens',
  health: 'Health and safety',
  allergies: 'Allergies',
  pickups: 'Pickups',
};

export function policyTitle(key) {
  return POLICY_TITLES[key] ?? key.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
}

/** Values in the profile that are the business's own public contact details (safe to keep in prompts). */
export function publicContactValues(business) {
  return [business.phone, business.email, business.address, business.emergency?.phone].filter(Boolean);
}

/**
 * Structural checks for a profile. Returns a list of problems (empty when valid).
 * Also enforces the fictional-data rules: 555-01xx phone numbers and @example.com email.
 */
export function validateBusiness(business) {
  const problems = [];
  const need = ['id', 'name', 'type', 'typeLabel', 'address', 'phone', 'email', 'hours', 'services', 'policies', 'faqs', 'tone'];
  for (const key of need) if (business[key] === undefined) problems.push(`missing "${key}"`);
  if (business.fictional !== true) problems.push('profile must be marked "fictional": true');
  if (business.type && !BUSINESS_TYPES[business.type]) problems.push(`unknown type "${business.type}"`);
  const text = JSON.stringify(business);
  for (const m of text.matchAll(/\b\d{3}[-.\s]\d{3}[-.\s]\d{4}\b/g)) {
    if (!/555[-.\s]01\d\d$/.test(m[0])) problems.push(`phone number outside the fictional 555-0100..0199 range: ${m[0]}`);
  }
  for (const m of text.matchAll(/[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+)/g)) {
    if (m[1].toLowerCase() !== 'example.com') problems.push(`email outside example.com: ${m[0]}`);
  }
  for (const service of business.services ?? []) {
    if (!service.name) problems.push('service without a name');
    if (!['fixed', 'from', 'free', 'quote'].includes(service.priceType)) problems.push(`bad priceType on ${service.name}`);
    if (['fixed', 'from'].includes(service.priceType) && typeof service.price !== 'number') problems.push(`missing price on ${service.name}`);
    if (service.priceType === 'quote' && !service.priceNote) problems.push(`quote service ${service.name} needs a priceNote`);
  }
  for (const key of WEEKDAY_KEYS) {
    if (!(key in (business.hours ?? {}))) problems.push(`hours missing day "${key}"`);
  }
  return problems;
}
