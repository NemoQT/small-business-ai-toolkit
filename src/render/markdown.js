// Markdown views of toolkit results, shared by the CLI and scripts/generate-examples.js.
// Pure string building: no I/O.

import { CATEGORIES } from '../core/inquiries.js';
import { NO_SEND_NOTICE, approveDraft, queueSummary, rejectDraft } from '../core/followups.js';
import { describeRedaction, redact } from '../core/privacy.js';
import { publicContactValues } from '../core/business.js';
import { formatDayHuman, formatHuman, requireLocal } from '../core/util.js';

export const BANNER = 'Demonstration with fictional data. Nothing is sent anywhere. Drafts need your review.';

const PRIORITY_LABEL = { urgent: 'Urgent', high: 'High', normal: 'Normal', low: 'Low' };

function cell(text) {
  return String(text ?? '').replace(/\|/g, '\\|').replace(/\n+/g, ' ');
}

function table(headers, rows) {
  return [
    `| ${headers.join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`),
  ].join('\n');
}

function fence(text) {
  return `\`\`\`text\n${String(text).trim()}\n\`\`\``;
}

function quote(text) {
  return String(text).trim().split('\n').map((l) => `> ${l}`).join('\n');
}

export function renderBusinesses(businesses) {
  return [
    '# Fictional businesses in this demo',
    '',
    table(['ID', 'Name', 'Type', 'Hours'], businesses.map((b) => [`\`${b.id}\``, b.name, b.typeLabel, b.hoursSummary])),
    '',
    'Use any ID (or a unique start of one, such as `northfield`) with `--business`.',
  ].join('\n');
}

export function renderInquiryItem(item, index) {
  const { inquiry, classification: c, reply } = item;
  const received = inquiry.receivedAt ? formatHuman(requireLocal(inquiry.receivedAt)) : 'unknown time';
  const lines = [
    `### ${index}. ${PRIORITY_LABEL[c.priority]}: ${c.displayLabel}, from ${inquiry.from?.name ?? 'unknown sender'}`,
    '',
    `${inquiry.channel ?? 'Message'}, ${received}`,
    '',
    quote(inquiry.text),
    '',
    `- **Confidence:** ${c.confidence}`,
    `- **Signals:** ${c.signals.length ? c.signals.map((s) => `${s.label} ("${s.matched}")`).join('; ') : 'none matched'}`,
    `- **Needs a person:** ${c.needsHuman ? c.humanReasons.map((r) => r.text).join(' ') : 'no'}`,
    '',
    `Draft reply (subject: ${reply.subject}):`,
    '',
    fence(reply.body),
  ];
  return lines.join('\n');
}

export function renderInquiries(triage, business) {
  const s = triage.summary;
  const rows = triage.items.map((item, i) => [
    i + 1,
    item.inquiry.receivedAt ? formatHuman(requireLocal(item.inquiry.receivedAt)) : '',
    item.inquiry.from?.name ?? 'unknown',
    item.classification.displayLabel,
    PRIORITY_LABEL[item.classification.priority],
    item.classification.needsHuman ? 'Yes' : 'No',
  ]);
  return [
    `## Inquiries: ${business.name}`,
    '',
    `${s.total} messages, sorted by priority. ${s.needsHuman} need a person. Every reply below is a draft; nothing has been sent.`,
    '',
    table(['#', 'Received', 'From', 'Category', 'Priority', 'Needs a person'], rows),
    '',
    ...triage.items.map((item, i) => `${renderInquiryItem(item, i + 1)}\n`),
  ].join('\n').trimEnd();
}

export function renderFollowups(plan, business) {
  const summary = queueSummary(plan.queue);
  const rows = plan.tasks.map((t) => [t.dueLabel, t.title, t.assignee, t.stateLabel || t.state, t.dueRule]);
  const out = [
    `## Follow-ups: ${business.name}`,
    '',
    plan.now ? `Demo clock: ${formatHuman(requireLocal(plan.now))}. Due times count only opening hours, except where the business runs a 24/7 emergency line.` : '',
    '',
    table(['Due', 'Task', 'Owner', 'Status', 'Rule'], rows),
    '',
  ];
  if (plan.skipped.length) {
    out.push('Skipped:', '', ...plan.skipped.map((s) => `- ${s.inquiryId}: ${s.reason}`), '');
  }
  out.push(`### Approval queue: ${summary.total} drafts (${summary.draft} draft, ${summary.approved} approved, ${summary.rejected} rejected, ${summary.sent} sent)`, '');
  out.push(`> ${NO_SEND_NOTICE}`, '');
  for (const task of plan.tasks) {
    out.push(`#### ${task.title}`, '', `Due ${task.dueLabel}. Status: draft.`, '', fence(task.draft.body), '');
  }
  return out.join('\n').trimEnd();
}

export function renderCalendar(calendar) {
  const rows = calendar.entries.map((e) => [formatDayHuman(requireLocal(e.date)), e.channelLabel, e.pillarLabel, e.topic]);
  return [
    `## Content calendar: ${formatDayHuman(requireLocal(calendar.start))} to ${formatDayHuman(requireLocal(calendar.end))}`,
    '',
    `${calendar.entries.length} draft posts across ${calendar.channels.join(', ')}. Seed: \`${calendar.seed}\` (same seed, same drafts).`,
    '',
    table(['Date', 'Channel', 'Type', 'Topic'], rows),
  ].join('\n');
}

export function renderPostDraft(entry) {
  const head = entry.date ? `${formatDayHuman(requireLocal(entry.date))}, ${entry.channelLabel}` : entry.channelLabel;
  return [
    `#### ${head}: ${entry.pillarLabel}`,
    '',
    fence(entry.text),
    '',
    `Photo idea: ${entry.photoIdea}`,
    ...(entry.notes ?? []).map((n) => `\nNote: ${n}`),
  ].join('\n');
}

export function renderMarketing({ calendar, promotions, ideas, business, seasonLabel }) {
  const out = [`## Marketing drafts: ${business.name}`, '', '> Every post below is a draft for the owner to edit. Nothing is posted anywhere.', '', renderCalendar(calendar), '', '### Post drafts', ''];
  for (const entry of calendar.entries) out.push(renderPostDraft(entry), '');
  out.push(`### Seasonal ideas: ${seasonLabel}`, '');
  if (!promotions.length) out.push('No listed US seasonal moments in this period for this type of business.', '');
  for (const p of promotions) {
    out.push(`- **${p.moment}${p.season ? '' : ` (${formatDayHuman(requireLocal(p.date))})`}:** ${p.idea}`);
  }
  if (promotions.length) out.push('', `Before running any of these: ${promotions[0].checks.join(' ')}`, '');
  out.push(`### Ongoing ideas for a ${business.typeLabel.toLowerCase()}`, '');
  for (const idea of ideas) out.push(`- **${idea.idea}** ${idea.why} (Effort: ${idea.effort.toLowerCase()}.)`);
  return out.join('\n').trimEnd();
}

export function renderPrompt(prompt) {
  return [
    `## Copy-ready prompt: ${prompt.title}`,
    '',
    `Privacy: ${prompt.redaction.summary} Paste this into ChatGPT or any assistant you already use; no API key is needed.`,
    '',
    fence(prompt.text),
  ].join('\n');
}

export function renderAiDraft(result) {
  return [`## ${result.label}`, '', `Model: ${result.model}. Personal data replaced before sending: ${result.redaction.total}.`, '', fence(result.text)].join('\n');
}

/** The guided end-to-end walkthrough used by `sbt demo`. */
export function renderDemo({ business, triage, plan, calendar, promotions, prompt, now, seasonLabel }) {
  const top = triage.items[0];
  // Show the approval states working: approve the first draft, reject the last one.
  let queue = plan.queue;
  if (queue.items.length) queue = approveDraft(queue, queue.items[0].id, { by: 'Owner (demo)', at: now });
  if (queue.items.length > 1) queue = rejectDraft(queue, queue.items[queue.items.length - 1].id, { by: 'Owner (demo)', at: now, reason: 'Will call instead' });
  const q = queueSummary(queue);
  const piiItem = [...triage.items].sort((a, b) => redact(b.inquiry.text).total - redact(a.inquiry.text).total)[0];
  const piiReport = redact(piiItem.inquiry.text, { allow: publicContactValues(business) });
  const promptLines = prompt.text.split('\n');
  const excerpt = promptLines.slice(0, 18).join('\n');

  return [
    '# Small Business AI Toolkit: guided demo',
    '',
    `**Business:** ${business.name}, a fictional ${business.typeLabel.toLowerCase()}  `,
    `**Demo clock:** ${formatHuman(requireLocal(now))}`,
    '',
    `> ${BANNER}`,
    '',
    '## Step 1. Sort the inbox',
    '',
    `The rules sorted ${triage.summary.total} messages. ${triage.summary.needsHuman} were flagged for a person (complaints, refunds, emergencies, health or safety, legal, low confidence).`,
    '',
    table(['Priority', 'Category', 'From', 'Needs a person'], triage.items.map((i) => [PRIORITY_LABEL[i.classification.priority], i.classification.displayLabel, i.inquiry.from?.name ?? 'unknown', i.classification.needsHuman ? i.classification.humanReasons.map((r) => r.code).join(', ') : 'no'])),
    '',
    '## Step 2. The most urgent message, with its draft reply',
    '',
    renderInquiryItem(top, 1),
    '',
    '## Step 3. Follow-up tasks and the approval queue',
    '',
    `${plan.tasks.length} tasks with due dates that respect opening hours. ${plan.skipped.length ? `${plan.skipped.length} likely spam message${plan.skipped.length === 1 ? ' was' : 's were'} skipped.` : 'No messages were skipped.'}`,
    '',
    table(['Due', 'Task', 'Status'], plan.tasks.slice(0, 8).map((t) => [t.dueLabel, t.title, t.stateLabel || t.state])),
    '',
    `To show the approval states, the demo approved one draft and rejected another: ${q.draft} draft, ${q.approved} approved, ${q.rejected} rejected, **${q.sent} sent**.`,
    '',
    `> ${NO_SEND_NOTICE}`,
    '',
    '## Step 4. Marketing drafts for the next two weeks',
    '',
    renderCalendar(calendar),
    '',
    renderPostDraft(calendar.entries[0]),
    '',
    `Seasonal ideas (${seasonLabel}): ${promotions.map((p) => p.moment).join(', ') || 'none listed'}.`,
    '',
    '## Step 5. Privacy: what would leave the device',
    '',
    `Before any text goes into a prompt, personal data is replaced. Message from ${piiItem.inquiry.from?.name ?? 'unknown'} after redaction (${describeRedaction(piiReport)}):`,
    '',
    quote(piiReport.text),
    '',
    '## Step 6. A copy-ready ChatGPT prompt (first lines)',
    '',
    fence(`${excerpt}\n...`),
    '',
    `The full prompt is ${promptLines.length} lines. Print it with \`node bin/sbt.js prompt inquiry-reply --business ${business.id}\`.`,
    '',
    '## What this demo did not do',
    '',
    '- It sent no messages and posted nothing. There is no send function in the code.',
    '- It made no network calls. Live AI calls are off unless you pass `--ai` and set `OPENAI_API_KEY` and `SBT_MODEL`.',
    '- It did not decide anything for the owner. Every reply, follow-up and post is a draft.',
  ].join('\n');
}
