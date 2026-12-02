// Follow-up tasks, due dates and the approval queue.
//
// There is deliberately no send function anywhere in this codebase. Approving a draft
// changes its status in local state and nothing else; the owner copies approved text
// into their own email, text or messaging tool. SENDING_ENABLED documents that, and a
// test scans the source tree to prove no sending capability exists.

import {
  addDays, addMinutes, atMinutes, deepFreeze, formatHuman, formatLocal, hhmmToMinutes, parseLocal,
  requireLocal, startOfDay, weekdayKey,
} from './util.js';
import { hoursFor } from './business.js';
import { DRAFT_MARKER, classifyInquiry, draftReply } from './inquiries.js';

/** This toolkit cannot send messages. Nothing in the code base can change that at runtime. */
export const SENDING_ENABLED = false;

export const NO_SEND_NOTICE = 'This toolkit cannot send messages. Approving a draft only marks it as approved here. Copy the text into your own email, text or messaging app to send it.';

/**
 * Default response rules by inquiry category. `respond.minutes` counts business minutes
 * (opening hours only) unless `clock: 'wall'`. `nudge` adds a second task that checks back
 * if the customer has gone quiet.
 */
export const DEFAULT_FOLLOWUP_RULES = deepFreeze({
  emergency: { respond: { minutes: 15, clock: 'wall' }, assignee: 'Owner or on-call technician', nudge: null },
  complaint: { respond: { minutes: 120 }, assignee: 'Owner', nudge: { businessDays: 3 } },
  reschedule_cancel: { respond: { minutes: 60 }, assignee: 'Front desk', nudge: null },
  booking: { respond: { minutes: 120 }, assignee: 'Front desk', nudge: { businessDays: 2 } },
  pricing: { respond: { minutes: 240 }, assignee: 'Front desk', nudge: { businessDays: 2 } },
  hours_location: { respond: { minutes: 240 }, assignee: 'Front desk', nudge: null },
  job_application: { respond: { businessDays: 3 }, assignee: 'Owner', nudge: null },
  other: { respond: { minutes: 240 }, assignee: 'Front desk', nudge: null },
  spam: { skip: true },
});

// ---------------------------------------------------------------- business-hours arithmetic

function openInterval(business, day) {
  const hours = hoursFor(business, weekdayKey(day));
  if (!hours) return null;
  return { open: atMinutes(day, hhmmToMinutes(hours.open)), close: atMinutes(day, hhmmToMinutes(hours.close)) };
}

/** Add minutes that only count while the business is open. Starts at the next opening if closed. */
export function addBusinessMinutes(start, minutes, business) {
  let t = parseLocal(start) ?? requireLocal(start, 'start time');
  let remaining = minutes;
  for (let i = 0; i < 21; i += 1) {
    const day = startOfDay(t);
    const interval = openInterval(business, day);
    if (interval) {
      if (t < interval.open) t = interval.open;
      if (t < interval.close) {
        const available = (interval.close - t) / 60000;
        if (remaining <= available) return addMinutes(t, remaining);
        remaining -= available;
      }
    }
    t = addDays(day, 1);
  }
  throw new Error(`${business.name} has no opening hours in the next three weeks; check the profile.`);
}

/** The nth open day after the given date (n >= 1). */
export function nthOpenDayAfter(start, n, business) {
  let day = startOfDay(parseLocal(start) ?? requireLocal(start, 'start time'));
  let found = 0;
  for (let i = 0; i < 60; i += 1) {
    day = addDays(day, 1);
    if (openInterval(business, day)) {
      found += 1;
      if (found === n) return day;
    }
  }
  throw new Error(`${business.name} has no opening hours in the next 60 days; check the profile.`);
}

function describeRule(rule, business) {
  const r = rule.respond;
  if (r.businessDays) return `by closing time on the ${ordinal(r.businessDays)} business day after it arrived`;
  if (r.clock === 'wall' && business.emergency?.offered) return `within ${r.minutes} minutes, day or night (emergency line)`;
  return `within ${formatDuration(r.minutes)} of business hours after it arrived (only open hours count)`;
}

function ordinal(n) {
  const suffix = n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th';
  return `${n}${suffix}`;
}

export function formatDuration(minutes) {
  const m = Math.round(Math.abs(minutes));
  if (m >= 24 * 60) {
    const days = Math.round(m / 1440);
    return `about ${days} day${days === 1 ? '' : 's'}`;
  }
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h && rest) return `${h} h ${rest} min`;
  if (h) return `${h} hour${h === 1 ? '' : 's'}`;
  return `${rest} min`;
}

/** First-response due time for an inquiry under a rule. */
export function firstResponseDue(receivedAt, rule, business) {
  const received = requireLocal(receivedAt, 'receivedAt');
  const r = rule.respond;
  if (r.businessDays) {
    const day = nthOpenDayAfter(received, r.businessDays, business);
    return openInterval(business, day).close;
  }
  if (r.clock === 'wall' && business.emergency?.offered) return addMinutes(received, r.minutes);
  return addBusinessMinutes(received, r.minutes, business);
}

function ruleKey(classification) {
  if (classification.category === 'spam_other') return classification.likelySpam ? 'spam' : 'other';
  return classification.category;
}

function timing(due, now) {
  if (!now) return { state: 'scheduled', label: '' };
  const diff = (due - now) / 60000;
  if (diff < 0) return { state: 'overdue', label: `overdue by ${formatDuration(diff)}` };
  if (startOfDay(due).getTime() === startOfDay(now).getTime()) return { state: 'due-today', label: `due in ${formatDuration(diff)}` };
  return { state: 'upcoming', label: `due in ${formatDuration(diff)}` };
}

function nudgeDraft(category, inquiry, business) {
  const name = inquiry.from?.name;
  const greeting = name ? `Hi ${name},` : 'Hi there,';
  const signOff = business.tone?.signOff ?? `The ${business.name} team`;
  let middle;
  if (category === 'booking') {
    middle = [
      'Just following up on your message about booking with us.',
      business.booking?.method ? `If you'd still like to come in: ${business.booking.method}` : 'If you would still like to come in, reply here and we will help.',
      "If you've already booked or your plans have changed, there's no need to reply.",
    ];
  } else if (category === 'pricing') {
    middle = [
      'Just checking whether you had any other questions about our prices or services.',
      business.booking?.method ? `When you're ready: ${business.booking.method}` : 'Reply here whenever you are ready.',
    ];
  } else {
    const owner = business.staff?.owner ?? 'our owner';
    middle = [
      `I wanted to check in after your conversation with ${owner}.`,
      `If anything still isn't right, reply here or call us at ${business.phone}.`,
    ];
  }
  return [greeting, ...middle, signOff].join('\n\n') + `\n\n---\n${DRAFT_MARKER}`;
}

/**
 * Turn inquiries into follow-up tasks with due dates and drafts.
 * @param {Array} inquiries [{ id, text, receivedAt, from?, channel? }]
 * @param {object} business profile
 * @param {object} [options]
 * @param {string} [options.now] reference time ("2026-12-01T09:30") for overdue/due-today labels
 * @param {object} [options.rules] per-category overrides merged over DEFAULT_FOLLOWUP_RULES
 */
export function planFollowUps(inquiries, business, { now, rules = {} } = {}) {
  const merged = { ...DEFAULT_FOLLOWUP_RULES };
  for (const [key, value] of Object.entries(rules)) {
    if (!(key in DEFAULT_FOLLOWUP_RULES)) throw new Error(`Unknown follow-up rule "${key}". Use one of: ${Object.keys(DEFAULT_FOLLOWUP_RULES).join(', ')}`);
    merged[key] = { ...DEFAULT_FOLLOWUP_RULES[key], ...value };
  }
  const nowDate = now ? requireLocal(now, 'now') : null;
  const tasks = [];
  const skipped = [];

  for (const inquiry of inquiries) {
    const classification = classifyInquiry(inquiry.text, { business });
    const key = ruleKey(classification);
    const rule = merged[key];
    if (rule.skip) {
      skipped.push({ inquiryId: inquiry.id, reason: 'Likely spam: no task created. Review it, then archive or delete it.' });
      continue;
    }
    const reply = draftReply(inquiry, business, { classification, now });
    const due = firstResponseDue(inquiry.receivedAt, rule, business);
    const t = timing(due, nowDate);
    tasks.push({
      id: `${inquiry.id}-reply`,
      inquiryId: inquiry.id,
      kind: 'first-response',
      title: `Reply to ${inquiry.from?.name ?? 'sender'} (${classification.displayLabel.toLowerCase()})`,
      category: classification.category,
      priority: classification.priority,
      assignee: rule.assignee,
      due: formatLocal(due),
      dueLabel: formatHuman(due),
      dueRule: describeRule(rule, business),
      state: t.state,
      stateLabel: t.label,
      needsHuman: classification.needsHuman,
      humanReasons: classification.humanReasons,
      draft: { subject: reply.subject, body: reply.body },
    });
    if (rule.nudge?.businessDays) {
      const day = nthOpenDayAfter(due, rule.nudge.businessDays, business);
      const nudgeDue = addMinutes(openInterval(business, day).open, 60);
      const nt = timing(nudgeDue, nowDate);
      tasks.push({
        id: `${inquiry.id}-check-back`,
        inquiryId: inquiry.id,
        kind: 'check-back',
        title: `Check back with ${inquiry.from?.name ?? 'sender'} if there is no reply`,
        category: classification.category,
        priority: 'normal',
        assignee: rule.assignee,
        due: formatLocal(nudgeDue),
        dueLabel: formatHuman(nudgeDue),
        dueRule: `${rule.nudge.businessDays} business days after the reply is due, one hour after opening; skip it if the customer has answered`,
        state: nt.state,
        stateLabel: nt.label,
        needsHuman: false,
        humanReasons: [],
        draft: { subject: 'Following up', body: nudgeDraft(classification.category, inquiry, business) },
      });
    }
  }

  tasks.sort((a, b) => a.due.localeCompare(b.due) || a.id.localeCompare(b.id));
  return { now: nowDate ? formatLocal(nowDate) : null, tasks, skipped, queue: createApprovalQueue(tasks, { at: now }) };
}

// ---------------------------------------------------------------- approval queue

export const APPROVAL_STATES = Object.freeze(['draft', 'approved', 'rejected']);

/** The only allowed transitions. Approved and rejected are final. */
export const ALLOWED_TRANSITIONS = deepFreeze({
  draft: ['approved', 'rejected'],
  approved: [],
  rejected: [],
});

export class ApprovalError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ApprovalError';
  }
}

/** Build a queue from tasks (or any objects with id, title and draft { subject, body }). */
export function createApprovalQueue(tasks, { at } = {}) {
  return {
    items: tasks.filter((t) => t.draft).map((t) => ({
      id: t.id,
      title: t.title,
      subject: t.draft.subject,
      body: t.draft.body,
      status: 'draft',
      sent: false,
      history: [{ status: 'draft', at: at ?? null, by: 'toolkit', note: 'Drafted from the business profile' }],
    })),
  };
}

function updateItem(queue, id, change) {
  let found = false;
  const items = queue.items.map((item) => {
    if (item.id !== id) return item;
    found = true;
    return change(item);
  });
  if (!found) throw new ApprovalError(`No draft with id "${id}" in the queue.`);
  return { ...queue, items };
}

function moveTo(queue, id, status, { by = 'Owner', at = null, note = '' } = {}) {
  return updateItem(queue, id, (item) => {
    if (!ALLOWED_TRANSITIONS[item.status].includes(status)) {
      throw new ApprovalError(`Cannot move "${id}" from ${item.status} to ${status}. Only drafts can be approved or rejected.`);
    }
    const next = { ...item, status, history: [...item.history, { status, at, by, note }] };
    if (status === 'approved') next.nextStep = NO_SEND_NOTICE;
    return next;
  });
}

export function approveDraft(queue, id, options = {}) {
  return moveTo(queue, id, 'approved', options);
}

export function rejectDraft(queue, id, { reason, ...options } = {}) {
  if (!reason || !String(reason).trim()) throw new ApprovalError('A reason is required to reject a draft.');
  return moveTo(queue, id, 'rejected', { ...options, note: reason });
}

/** Edit the text of a draft. Only drafts can be edited; the status stays "draft". */
export function editDraft(queue, id, body, { by = 'Owner', at = null } = {}) {
  return updateItem(queue, id, (item) => {
    if (item.status !== 'draft') throw new ApprovalError(`Cannot edit "${id}": it is already ${item.status}.`);
    return { ...item, body: String(body), history: [...item.history, { status: 'draft', at, by, note: 'Edited' }] };
  });
}

export function queueSummary(queue) {
  const counts = Object.fromEntries(APPROVAL_STATES.map((s) => [s, 0]));
  for (const item of queue.items) counts[item.status] += 1;
  return { total: queue.items.length, ...counts, sent: 0 };
}
