// Shared helpers: seeded randomness, naive local dates, text and money formatting.
//
// Dates: every timestamp in this toolkit is a "naive local time" string such as
// "2026-12-01T09:30" — the business's own wall clock, with no time zone. Internally
// they are held in Date objects using the UTC fields only, so results are identical
// on every machine and in every browser regardless of the viewer's time zone.

/** FNV-1a 32-bit hash of a string. Used to turn text seeds into numbers. */
export function hashString(text) {
  let hash = 0x811c9dc5;
  const str = String(text);
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Small deterministic PRNG (mulberry32). Same seed, same sequence, everywhere. */
export function createRng(seed) {
  let state = typeof seed === 'number' ? seed >>> 0 : hashString(seed);
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pickOne(rng, list) {
  if (!list.length) throw new Error('pickOne needs a non-empty list');
  return list[Math.floor(rng() * list.length)];
}

export function shuffled(rng, list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// ---------------------------------------------------------------- dates

export const WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'];
export const MONTH_SHORT = MONTH_NAMES.map((m) => m.slice(0, 3));

const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/;

/** Parse "YYYY-MM-DD" or "YYYY-MM-DDTHH:mm[:ss]" as a naive local time. Returns null if invalid. */
export function parseLocal(value) {
  if (value instanceof Date) return new Date(value.getTime());
  const m = LOCAL_RE.exec(String(value ?? '').trim());
  if (!m) return null;
  const [, y, mo, d, h = '0', mi = '0', s = '0'] = m;
  const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s)));
  if (date.getUTCMonth() !== Number(mo) - 1 || date.getUTCDate() !== Number(d)) return null;
  return date;
}

/** Like parseLocal but throws a readable error. */
export function requireLocal(value, label = 'date') {
  const parsed = parseLocal(value);
  if (!parsed) throw new Error(`Invalid ${label}: "${value}". Use YYYY-MM-DD or YYYY-MM-DDTHH:mm.`);
  return parsed;
}

const pad = (n) => String(n).padStart(2, '0');

export function formatDate(date) {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export function formatLocal(date) {
  return `${formatDate(date)}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

export function weekdayIndex(date) {
  return date.getUTCDay();
}

export function weekdayKey(date) {
  return WEEKDAY_KEYS[date.getUTCDay()];
}

export function addDays(date, days) {
  return new Date(date.getTime() + days * 86400000);
}

export function addMinutes(date, minutes) {
  return new Date(date.getTime() + minutes * 60000);
}

export function startOfDay(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/** Monday on or before the given date. */
export function startOfWeekMonday(date) {
  const day = startOfDay(date);
  const offset = (day.getUTCDay() + 6) % 7;
  return addDays(day, -offset);
}

/** Monday strictly after the given date (or the same day if it is a Monday and inclusive is true). */
export function nextMonday(date, { inclusive = false } = {}) {
  const day = startOfDay(date);
  if (inclusive && day.getUTCDay() === 1) return day;
  const offset = ((8 - day.getUTCDay()) % 7) || 7;
  return addDays(day, offset);
}

export function minutesOfDay(date) {
  return date.getUTCHours() * 60 + date.getUTCMinutes();
}

/** "HH:mm" to minutes after midnight. */
export function hhmmToMinutes(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm));
  if (!m) throw new Error(`Invalid time "${hhmm}". Use HH:mm.`);
  return Number(m[1]) * 60 + Number(m[2]);
}

export function atMinutes(day, minutes) {
  return addMinutes(startOfDay(day), minutes);
}

/** "09:30" or minutes -> "9:30 AM". */
export function formatTime12(value) {
  const total = typeof value === 'number' ? value : hhmmToMinutes(value);
  const h24 = Math.floor(total / 60) % 24;
  const minutes = total % 60;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${pad(minutes)} ${suffix}`;
}

/** "Tue 1 Dec 2026" */
export function formatDayHuman(date) {
  return `${WEEKDAY_SHORT[date.getUTCDay()]} ${date.getUTCDate()} ${MONTH_SHORT[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** "Tue 1 Dec 2026, 9:30 AM" */
export function formatHuman(date) {
  return `${formatDayHuman(date)}, ${formatTime12(minutesOfDay(date))}`;
}

/** "1 December 2026" */
export function formatLongDate(date) {
  return `${date.getUTCDate()} ${MONTH_NAMES[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** Whole days from a to b (b - a), based on calendar days. */
export function daysBetween(a, b) {
  return Math.round((startOfDay(b).getTime() - startOfDay(a).getTime()) / 86400000);
}

/** The nth (1-based) weekday (0=Sun) of a month; n = -1 means the last one. */
export function nthWeekdayOfMonth(year, monthIndex, weekday, n) {
  if (n > 0) {
    const first = new Date(Date.UTC(year, monthIndex, 1));
    const offset = (weekday - first.getUTCDay() + 7) % 7;
    return new Date(Date.UTC(year, monthIndex, 1 + offset + (n - 1) * 7));
  }
  const last = new Date(Date.UTC(year, monthIndex + 1, 0));
  const offset = (last.getUTCDay() - weekday + 7) % 7;
  return new Date(Date.UTC(year, monthIndex, last.getUTCDate() - offset));
}

// ---------------------------------------------------------------- text and numbers

/** Lowercase, straight quotes, apostrophes removed, whitespace collapsed. Used for rule matching. */
export function normalizeForMatch(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[‘’‛`´']/g, '')
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

export function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function round1(n) {
  return Math.round((n + Number.EPSILON) * 10) / 10;
}

/** 65 -> "$65", 1234.5 -> "$1,234.50" */
export function formatMoney(amount) {
  const value = round2(Number(amount));
  const hasCents = Math.abs(value % 1) > 0.000001;
  return `$${value.toLocaleString('en-US', {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

/** 0.1234 -> "12.3%" */
export function formatPercent(ratio, digits = 1) {
  if (ratio === null || ratio === undefined || Number.isNaN(ratio)) return 'n/a';
  return `${(ratio * 100).toFixed(digits)}%`;
}

export function capitalize(text) {
  const s = String(text ?? '');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Join a list as "a, b and c". */
export function joinList(items, conjunction = 'and') {
  const list = items.filter(Boolean);
  if (list.length <= 1) return list.join('');
  return `${list.slice(0, -1).join(', ')} ${conjunction} ${list[list.length - 1]}`;
}

export function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
}
