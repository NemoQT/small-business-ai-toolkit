// Command implementations shared by bin/sbt.js and scripts/generate-examples.js.
// Each returns { data, markdown } and never prints or exits.

import { triageInbox } from '../core/inquiries.js';
import { planFollowUps } from '../core/followups.js';
import { buildContentCalendar, marketingIdeas, monthName, seasonalPromotions } from '../core/marketing.js';
import {
  PROMPT_TASKS, promptForCalendar, promptForFollowUp, promptForInquiry, promptForPost, promptForSeasonal,
} from '../core/prompts.js';
import { hoursSummary } from '../core/business.js';
import { formatDate, nextMonday, requireLocal } from '../core/util.js';
import { UsageError, loadBusinessBundle, loadBusinesses } from './data.js';
import {
  renderBusinesses, renderDemo, renderFollowups, renderInquiries, renderMarketing, renderPrompt,
} from '../render/markdown.js';

export const COMMANDS = ['demo', 'inquiries', 'followups', 'marketing', 'prompt', 'businesses'];

function intOption(value, name, fallback, min, max) {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new UsageError(`--${name} must be a whole number from ${min} to ${max}.`);
  return n;
}

function context(options) {
  const bundle = loadBusinessBundle(options.business);
  const now = options.now ?? bundle.demoNow;
  try {
    requireLocal(now, '--now');
  } catch (error) {
    throw new UsageError(error.message);
  }
  return { ...bundle, now };
}

function season(startDate) {
  const d = requireLocal(startDate);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const next = month === 12 ? { m: 1, y: year + 1 } : { m: month + 1, y: year };
  return { year, month, label: `${monthName(month)} ${year} and ${monthName(next.m)} ${next.y}` };
}

function marketingData(ctx, options, defaultWeeks) {
  const weeks = intOption(options.weeks, 'weeks', defaultWeeks, 1, 12);
  let start = options.start;
  if (start) {
    try {
      requireLocal(start, '--start');
    } catch (error) {
      throw new UsageError(error.message);
    }
  } else {
    start = formatDate(nextMonday(requireLocal(ctx.now)));
  }
  const calendar = buildContentCalendar(ctx.business, { start, weeks });
  const s = season(calendar.start);
  const promotions = seasonalPromotions(ctx.business, { year: s.year, month: s.month });
  return { calendar, promotions, ideas: marketingIdeas(ctx.business), seasonLabel: s.label };
}

export function businessesCommand() {
  const list = loadBusinesses().map((b) => ({ id: b.id, name: b.name, typeLabel: b.typeLabel, hoursSummary: hoursSummary(b), fictional: b.fictional }));
  return { data: list, markdown: renderBusinesses(list) };
}

export function inquiriesCommand(options) {
  const ctx = context(options);
  const triage = triageInbox(ctx.inbox, ctx.business, { now: ctx.now });
  return { data: { business: ctx.business.id, now: ctx.now, ...triage }, markdown: renderInquiries(triage, ctx.business) };
}

export function followupsCommand(options) {
  const ctx = context(options);
  const plan = planFollowUps(ctx.inbox, ctx.business, { now: ctx.now });
  return { data: { business: ctx.business.id, ...plan }, markdown: renderFollowups(plan, ctx.business) };
}

export function marketingCommand(options) {
  const ctx = context(options);
  const m = marketingData(ctx, options, 4);
  return { data: { business: ctx.business.id, ...m }, markdown: renderMarketing({ ...m, business: ctx.business }) };
}

export function promptCommand(task, options) {
  if (!task) throw new UsageError(`The prompt command needs a task. Use one of: ${Object.keys(PROMPT_TASKS).join(', ')}`);
  if (!PROMPT_TASKS[task]) throw new UsageError(`Unknown prompt task "${task}". Use one of: ${Object.keys(PROMPT_TASKS).join(', ')}`);
  const ctx = context(options);
  let prompt;
  if (task === 'inquiry-reply') {
    const inquiry = options.message
      ? { id: 'cli', text: options.message, receivedAt: ctx.now }
      : triageInbox(ctx.inbox, ctx.business, { now: ctx.now }).items[0].inquiry;
    prompt = promptForInquiry(inquiry, ctx.business, { now: ctx.now });
  } else if (task === 'follow-up') {
    const plan = planFollowUps(ctx.inbox, ctx.business, { now: ctx.now });
    prompt = promptForFollowUp(plan.tasks[0], ctx.business);
  } else {
    const m = marketingData(ctx, options, 4);
    if (task === 'content-calendar') prompt = promptForCalendar(m.calendar, ctx.business);
    else if (task === 'social-post') prompt = promptForPost(m.calendar.entries[0], ctx.business);
    else prompt = promptForSeasonal(m.promotions, ctx.business, { label: m.seasonLabel });
  }
  return { data: { business: ctx.business.id, ...prompt }, markdown: renderPrompt(prompt), prompt, business: ctx.business };
}

export function demoCommand(options) {
  const ctx = context(options);
  const triage = triageInbox(ctx.inbox, ctx.business, { now: ctx.now });
  const plan = planFollowUps(ctx.inbox, ctx.business, { now: ctx.now });
  const m = marketingData(ctx, options, 2);
  const prompt = promptForInquiry(triage.items[0].inquiry, ctx.business, { now: ctx.now });
  const markdown = renderDemo({ business: ctx.business, triage, plan, calendar: m.calendar, promotions: m.promotions, prompt, now: ctx.now, seasonLabel: m.seasonLabel });
  return { data: { business: ctx.business.id, now: ctx.now, triage, followups: plan, marketing: m, prompt }, markdown };
}
