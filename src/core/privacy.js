// Redact personal data before text leaves the device (copied into a prompt or sent
// to an optional model). Best effort, pattern based, and transparent: the report says
// what kinds of data were replaced and where, but never repeats the original values.

export const REDACTION_TYPES = Object.freeze({
  email: 'Email address',
  card: 'Payment card number',
  ssn: 'Social Security number',
  phone: 'Phone number',
  address: 'Street address',
});

/** Luhn checksum for card-like digit strings. */
export function luhnValid(digits) {
  const clean = String(digits).replace(/\D/g, '');
  if (clean.length < 12 || clean.length > 19) return false;
  let sum = 0;
  let double = false;
  for (let i = clean.length - 1; i >= 0; i -= 1) {
    let d = clean.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

const SUFFIXES = ['street', 'st', 'avenue', 'ave', 'road', 'rd', 'boulevard', 'blvd', 'lane', 'ln', 'drive', 'dr',
  'court', 'ct', 'place', 'pl', 'way', 'terrace', 'ter', 'circle', 'cir', 'parkway', 'pkwy', 'highway', 'hwy',
  'route', 'rte', 'square', 'sq', 'trail', 'trl'];
// Street names must start with a capital letter ("18 Birch Lane"); this keeps phrases such as
// "2 kids and drive" from being read as an address. Lower-case addresses are missed: best effort.
const STREET_SUFFIX = `(?:${SUFFIXES.flatMap((s) => [s.charAt(0).toUpperCase() + s.slice(1), s, s.toUpperCase()]).join('|')})`;
const UNIT = '(?:[Aa]pt|[Aa]partment|[Uu]nit|[Ss]uite|[Ss]te|APT|UNIT|SUITE|#)';

// Order matters: earlier detectors claim text first, so a card number is not also read as a phone number.
const DETECTORS = [
  {
    type: 'email',
    re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g,
  },
  {
    type: 'card',
    re: /(?<![\d-])\d(?:[ -]?\d){12,18}(?![\d-])/g,
    accept: (value) => luhnValid(value),
  },
  {
    type: 'ssn',
    re: /(?<!\d)(?!000|666|9\d\d)\d{3}([- ])(?!00)\d{2}\1(?!0000)\d{4}(?!\d)/g,
  },
  {
    // Nine bare digits only count as an SSN when the text says so.
    type: 'ssn',
    re: /(?<=\b(?:ssn|social security(?: number| no\.?| #)?)[:#\s]*)\d{9}(?!\d)/gi,
  },
  {
    type: 'phone',
    re: /(?<![\w-])(?:\+?1[\s.-]?)?(?:\(\d{3}\)\s?|\d{3}[\s.-])\d{3}[\s.-]\d{4}(?![\w-])/g,
  },
  {
    type: 'phone',
    re: /(?<![\w$-])(?:\+?1[\s.-]?)?\d{10}(?![\w-])/g,
  },
  {
    type: 'phone',
    re: /(?<![\w$.-])\d{3}-\d{4}(?![\w-])/g,
  },
  {
    type: 'address',
    re: new RegExp(`\\b\\d{1,6}\\s+(?:[A-Z][A-Za-z'.-]*\\s+){1,4}${STREET_SUFFIX}\\b\\.?(?:,?\\s*${UNIT}\\.?\\s*[\\w-]+)?`, 'g'),
  },
  {
    type: 'address',
    re: /\b(?:p\.?\s?o\.?\s?box)\s+\d+\b/gi,
  },
];

/**
 * Replace personal data with numbered placeholders such as [EMAIL_1].
 * The same value always gets the same placeholder within one call.
 *
 * @param {string} text
 * @param {object} [options]
 * @param {string[]} [options.types] limit to these types (default: all)
 * @param {string[]} [options.allow] exact values to keep (e.g. the business's own public phone)
 * @returns {{ text: string, items: Array<{type:string,label:string,placeholder:string,start:number,end:number}>, counts: Record<string, number>, total: number }}
 */
export function redact(text, { types = Object.keys(REDACTION_TYPES), allow = [] } = {}) {
  const source = String(text ?? '');
  const claimed = [];
  const allowSet = new Set(allow.map((v) => String(v).toLowerCase()));

  for (const detector of DETECTORS) {
    if (!types.includes(detector.type)) continue;
    detector.re.lastIndex = 0;
    for (const match of source.matchAll(detector.re)) {
      const value = match[0].replace(/[.,]+$/, '');
      const start = match.index;
      const end = start + value.length;
      if (!value) continue;
      const lower = value.toLowerCase();
      if ([...allowSet].some((allowed) => allowed.includes(lower))) continue;
      if (detector.accept && !detector.accept(value)) continue;
      if (claimed.some((c) => start < c.end && c.start < end)) continue;
      claimed.push({ type: detector.type, start, end, value });
    }
  }

  claimed.sort((a, b) => a.start - b.start);
  const placeholderFor = new Map();
  const counters = {};
  const items = [];
  let output = '';
  let cursor = 0;
  for (const c of claimed) {
    const key = `${c.type}:${c.value.toLowerCase().replace(/\s+/g, ' ')}`;
    if (!placeholderFor.has(key)) {
      counters[c.type] = (counters[c.type] ?? 0) + 1;
      placeholderFor.set(key, `[${c.type.toUpperCase()}_${counters[c.type]}]`);
    }
    const placeholder = placeholderFor.get(key);
    output += source.slice(cursor, c.start) + placeholder;
    cursor = c.end;
    items.push({ type: c.type, label: REDACTION_TYPES[c.type], placeholder, start: c.start, end: c.end });
  }
  output += source.slice(cursor);

  const counts = {};
  for (const item of items) counts[item.type] = (counts[item.type] ?? 0) + 1;
  return { text: output, items, counts, total: items.length };
}

/** One-line, value-free description of a redaction report. */
export function describeRedaction(report) {
  if (!report.total) return 'No personal data detected.';
  const parts = Object.entries(report.counts)
    .map(([type, n]) => `${n} ${REDACTION_TYPES[type].toLowerCase()}${n === 1 ? '' : 's'}`);
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0];
  return `Replaced ${list} with placeholders.`;
}

/** True when the text contains payment cards or Social Security numbers. */
export function containsSensitiveIds(text) {
  const report = redact(text, { types: ['card', 'ssn'] });
  return { found: report.total > 0, types: Object.keys(report.counts) };
}
