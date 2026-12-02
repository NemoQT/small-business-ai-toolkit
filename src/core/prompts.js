// Copy-ready prompts for ChatGPT or any other assistant.
//
// This is how the browser demo "uses AI" without an API key: it builds a complete prompt
// (business facts, the redacted input, the exact output format, a review checklist and a
// privacy reminder) that the owner can paste into the assistant they already use.

import { businessContextLines, publicContactValues } from './business.js';
import { describeRedaction, redact } from './privacy.js';
import { CATEGORIES, DRAFT_MARKER, classifyInquiry, draftReply } from './inquiries.js';
import { formatDayHuman, requireLocal } from './util.js';

export const PRIVACY_REMINDER = 'Do not paste customer names, phone numbers, email addresses, card numbers, home addresses or health details into ChatGPT or any other assistant. This prompt replaced the personal data it could detect with placeholders such as [EMAIL_1] and [PHONE_1]. Names and unusual formats can slip through, so read the prompt once before you paste it.';

const COMMON_RULES = [
  'Use only the facts in BUSINESS CONTEXT. If something you need is missing, write [CHECK: what is missing] instead of guessing.',
  'Do not invent prices, availability, discounts, guarantees, deadlines or policies.',
  'Keep placeholders such as [EMAIL_1] or [PHONE_1] exactly as they are.',
  'Write in the tone described in BUSINESS CONTEXT. Plain words, short sentences, no emojis.',
];

const COMMON_CHECKS = [
  'Every price, time and policy matches your own records.',
  'Nothing promises availability, refunds or discounts you have not decided on.',
  'Placeholders like [PHONE_1] are filled in or removed.',
];

export const PROMPT_TASKS = Object.freeze({
  'inquiry-reply': {
    title: 'Reply to a customer message',
    inputLabel: 'CUSTOMER MESSAGE',
    produce: [
      'One reply, ready to paste into email or a messaging app, under 150 words.',
      'Start with a greeting using [CUSTOMER_NAME] and end with the sign-off from BUSINESS CONTEXT.',
      'If the notes say a person must handle it, write a short holding reply that says the owner will be in touch, and nothing more.',
      'On the last line write: DRAFT — needs owner approval.',
    ],
    checks: ['Anything flagged "needs a person" is handled by you personally, not by this reply.'],
  },
  'follow-up': {
    title: 'Follow-up message',
    inputLabel: 'FOLLOW-UP TASK',
    produce: [
      'One short, friendly follow-up message, under 90 words, that is easy to ignore if the customer has already acted.',
      'No pressure tactics and no invented deadlines.',
      'On the last line write: DRAFT — needs owner approval.',
    ],
    checks: ['The customer has not already replied or booked since the task was created.'],
  },
  'content-calendar': {
    title: 'Content calendar',
    inputLabel: 'CALENDAR REQUEST',
    produce: [
      'A table with columns: Date | Channel | Topic | Post text | Photo idea.',
      'One row per post in the date range, using the posting days and channels given.',
      'Use the seasonal moments listed where they fit; do not add offers.',
      'Under the table write: DRAFT — edit before posting.',
    ],
    checks: ['Holiday hours are confirmed before any holiday post goes out.', 'Photos are your own, with permission from anyone shown.'],
  },
  'social-post': {
    title: 'Social media post',
    inputLabel: 'POST REQUEST',
    produce: [
      'Three alternative versions of the post for the channel given, each under 80 words.',
      'For Instagram, end each version with up to 4 relevant hashtags.',
      'Under the versions write: DRAFT — edit before posting.',
    ],
    checks: ['Photos are your own, with permission from anyone shown.', 'No customer is named or quoted without their permission.'],
  },
  'seasonal-ideas': {
    title: 'Seasonal promotion ideas',
    inputLabel: 'SEASON',
    produce: [
      'Five promotion ideas for the moments listed, as a numbered list.',
      'For each: the idea in one sentence, why it suits this business, and what the owner must decide first (budget, staffing, stock).',
      'Do not state discount percentages or prices; leave those to the owner.',
      'Under the list write: DRAFT — ideas only, nothing is committed.',
    ],
    checks: ['Any discount fits your margins before you announce it.', 'Staff and stock can handle the extra demand.'],
  },
});

function block(text) {
  return `"""\n${String(text).trim()}\n"""`;
}

/**
 * Build a copy-ready prompt.
 * @param {keyof PROMPT_TASKS} task
 * @param {object} args
 * @param {object} args.business profile
 * @param {string} [args.input] free text from the user (redacted before use)
 * @param {string[]} [args.notes] extra lines (classification notes, dates, channels)
 * @param {string} [args.draft] the toolkit's own draft, offered as a starting point (redacted too)
 */
export function buildPrompt(task, { business, input = '', notes = [], draft = '' } = {}) {
  const spec = PROMPT_TASKS[task];
  if (!spec) throw new Error(`Unknown prompt task "${task}". Use one of: ${Object.keys(PROMPT_TASKS).join(', ')}`);
  if (!business) throw new Error('A business profile is required to build a prompt.');

  const allow = publicContactValues(business);
  const inputRedaction = redact(input, { allow });
  const draftRedaction = redact(draft, { allow });
  const noteRedaction = redact(notes.join('\n'), { allow });
  const total = inputRedaction.total + draftRedaction.total + noteRedaction.total;
  const counts = {};
  for (const r of [inputRedaction, draftRedaction, noteRedaction]) {
    for (const [type, n] of Object.entries(r.counts)) counts[type] = (counts[type] ?? 0) + n;
  }

  const sections = [
    `You are helping the owner of a small business write a ${spec.title.toLowerCase()}. The result is a draft for the owner to review and edit. It will not be sent or posted automatically.`,
    `BUSINESS CONTEXT (a fictional business used in a demonstration)\n${businessContextLines(business).map((l) => (l.startsWith('- ') ? `  ${l}` : `- ${l}`)).join('\n')}`,
  ];
  if (inputRedaction.text.trim()) sections.push(`${spec.inputLabel} (personal data replaced with placeholders)\n${block(inputRedaction.text)}`);
  if (noteRedaction.text.trim()) sections.push(`NOTES FROM THE TOOLKIT\n${noteRedaction.text.split('\n').map((l) => `- ${l}`).join('\n')}`);
  if (draftRedaction.text.trim()) sections.push(`STARTING DRAFT (improve the wording; keep every fact; do not add new ones)\n${block(draftRedaction.text)}`);
  sections.push(`WHAT TO PRODUCE\n${spec.produce.map((l) => `- ${l}`).join('\n')}`);
  sections.push(`RULES\n${COMMON_RULES.map((l) => `- ${l}`).join('\n')}`);
  const checklist = [...COMMON_CHECKS, ...spec.checks];
  sections.push(`CHECK BEFORE USING (for the owner)\n${checklist.map((l) => `- [ ] ${l}`).join('\n')}`);
  sections.push(`PRIVACY\n${PRIVACY_REMINDER}`);

  return {
    task,
    title: spec.title,
    text: sections.join('\n\n'),
    checklist,
    redaction: { total, counts, summary: describeRedaction({ total, counts }) },
  };
}

// ---------------------------------------------------------------- one helper per toolkit output

function stripMarker(body) {
  return String(body).replace(`\n\n---\n${DRAFT_MARKER}`, '').trim();
}

/** Prompt for replying to one inquiry. The customer's name is replaced by [CUSTOMER_NAME]. */
export function promptForInquiry(inquiry, business, { now } = {}) {
  const classification = classifyInquiry(inquiry.text, { business });
  const draft = draftReply(inquiry, business, { classification, customerName: '[CUSTOMER_NAME]', now });
  const notes = [
    `Rule-based category: ${CATEGORIES[classification.category]} (${classification.confidence} confidence).`,
    `Signals matched: ${classification.signals.map((s) => s.label).join('; ') || 'none'}.`,
    classification.needsHuman
      ? `Needs a person: ${classification.humanReasons.map((r) => r.text).join(' ')}`
      : 'Needs a person: no flags raised.',
  ];
  return buildPrompt('inquiry-reply', { business, input: inquiry.text, notes, draft: stripMarker(draft.body) });
}

/** Prompt for one follow-up task from planFollowUps(). */
export function promptForFollowUp(task, business) {
  const notes = [
    `Task: ${task.title}.`,
    `Due: ${task.dueLabel} (${task.dueRule}).`,
    task.kind === 'check-back' ? 'This is a check-back message for a customer who has not replied.' : 'This is the first reply to the customer.',
  ];
  return buildPrompt('follow-up', { business, notes, draft: stripMarker(task.draft.body).replace(/^Hi [^,\n]+,/, 'Hi [CUSTOMER_NAME],') });
}

/** Prompt for a whole content calendar from buildContentCalendar(). */
export function promptForCalendar(calendar, business) {
  const days = [...new Set(calendar.entries.map((e) => e.day))];
  const notes = [
    `Date range: ${formatDayHuman(requireLocal(calendar.start))} to ${formatDayHuman(requireLocal(calendar.end))} (${calendar.weeks} week${calendar.weeks === 1 ? '' : 's'}).`,
    `Posting days: ${days.join(', ')}. Channels: ${calendar.channels.join(', ')}.`,
    calendar.momentsConsidered.length
      ? `Seasonal moments in range: ${calendar.momentsConsidered.map((m) => `${m.name} (${m.date})`).join('; ')}.`
      : 'No seasonal moments in range.',
    `Highlights the owner wants to mention: ${(business.marketing?.highlights ?? []).join('; ')}.`,
  ];
  return buildPrompt('content-calendar', { business, notes });
}

/** Prompt for one calendar entry or social post draft. */
export function promptForPost(entry, business) {
  const notes = [
    `Channel: ${entry.channelLabel}. Topic: ${entry.topic}.`,
    entry.date ? `Planned date: ${formatDayHuman(requireLocal(entry.date))}.` : 'No date planned yet.',
    `Photo idea: ${entry.photoIdea}`,
  ];
  return buildPrompt('social-post', { business, notes, draft: entry.text });
}

/** Prompt for seasonal promotion ideas from seasonalPromotions(). */
export function promptForSeasonal(promotions, business, { label = 'the coming weeks' } = {}) {
  const notes = [
    `Season: ${label}.`,
    promotions.length
      ? `Moments to plan for: ${promotions.map((p) => `${p.moment} (${p.date})`).join('; ')}.`
      : 'No listed moments in this period; suggest everyday ideas.',
  ];
  return buildPrompt('seasonal-ideas', { business, notes });
}
