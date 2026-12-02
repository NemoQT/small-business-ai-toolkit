// Browser demo. Imports the same core modules as the CLI, straight from ../src/core/.
// Everything runs in this tab. The only network requests are same-origin reads of the
// fictional data files under ../data/ (see loadData). Nothing is uploaded or sent.

import { triageInbox } from '../src/core/inquiries.js';
import {
  NO_SEND_NOTICE, approveDraft, planFollowUps, queueSummary, rejectDraft,
} from '../src/core/followups.js';
import { CHANNELS, buildContentCalendar, marketingIdeas, monthName, seasonalPromotions } from '../src/core/marketing.js';
import {
  PRIVACY_REMINDER, promptForCalendar, promptForFollowUp, promptForInquiry, promptForPost, promptForSeasonal,
} from '../src/core/prompts.js';
import { hoursSummary, hoursTextFor } from '../src/core/business.js';
import {
  formatDate, formatDayHuman, formatHuman, nextMonday, requireLocal, weekdayKey, WEEKDAY_NAMES,
} from '../src/core/util.js';

const DATA_ROOT = '../data/';

/** The only network access in the app: same-origin reads of the bundled fictional data. */
async function loadData(path) {
  const response = await fetch(DATA_ROOT + path);
  if (!response.ok) throw new Error(`Could not load ${path} (HTTP ${response.status}).`);
  return response.json();
}

// ---------------------------------------------------------------- small DOM helpers

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value === false || value === null || value === undefined) continue;
    if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function icon(name) {
  const paths = {
    copy: 'M9 9h10v10H9z M5 15V5h10',
    check: 'M5 12l5 5 9-10',
    info: 'M12 8v.01 M12 11v6',
    alert: 'M12 8v5 M12 16v.01',
  };
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  if (name === 'info' || name === 'alert') {
    const circle = document.createElementNS(SVG_NS, 'circle');
    circle.setAttribute('cx', '12');
    circle.setAttribute('cy', '12');
    circle.setAttribute('r', '9');
    circle.setAttribute('fill', 'none');
    circle.setAttribute('stroke', 'currentColor');
    circle.setAttribute('stroke-width', '2');
    svg.append(circle);
  }
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', paths[name]);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

let toastTimer = null;
function announce(message) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
}

async function copyText(text, doneMessage) {
  try {
    await navigator.clipboard.writeText(text);
    announce(doneMessage);
  } catch {
    // Fallback for browsers that block the async clipboard API.
    const area = h('textarea', { class: 'visually-hidden', 'aria-hidden': 'true' });
    area.value = text;
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    announce(ok ? doneMessage : 'Copy is blocked in this browser. Open the preview and copy the text by hand.');
  }
}

/** "Copy ChatGPT prompt" button plus a preview of exactly what would be copied. */
function promptControls(buildPrompt, label = 'Copy ChatGPT prompt') {
  const prompt = buildPrompt();
  const button = h('button', {
    class: 'btn btn-primary',
    type: 'button',
    onclick: () => copyText(prompt.text, 'Prompt copied. Paste it into ChatGPT or any assistant, then check the result.'),
  }, icon('copy'), label);
  const preview = h('details', {},
    h('summary', {}, 'Preview the prompt'),
    h('p', { class: 'small muted' }, `${prompt.redaction.summary} ${PRIVACY_REMINDER}`),
    h('pre', { class: 'prompt', tabindex: '0', 'aria-label': `${prompt.title} prompt` }, prompt.text));
  return { button, preview };
}

function copyButton(text, label, message) {
  return h('button', { class: 'btn', type: 'button', onclick: () => copyText(text, message) }, icon('copy'), label);
}

// ---------------------------------------------------------------- state

const PRIORITY = {
  urgent: { label: 'Urgent', chip: 'chip-warn-strong' },
  high: { label: 'High', chip: 'chip-warn' },
  normal: { label: 'Normal', chip: 'chip-muted' },
  low: { label: 'Low', chip: 'chip-muted' },
};
const TASK_STATE = {
  overdue: { label: 'Overdue', chip: 'chip-warn-strong' },
  'due-today': { label: 'Due today', chip: 'chip-accent' },
  upcoming: { label: 'Upcoming', chip: 'chip-muted' },
  scheduled: { label: 'Scheduled', chip: 'chip-muted' },
};
const STATUS = {
  draft: { label: 'Draft', chip: 'chip-muted' },
  approved: { label: 'Approved', chip: 'chip-ok' },
  rejected: { label: 'Rejected', chip: 'chip-warn' },
};

const state = {
  manifest: null,
  bundles: new Map(),
  view: new Map(),
  id: null,
  tab: 'inquiries',
};

function current() {
  return state.bundles.get(state.id);
}

function viewState() {
  if (!state.view.has(state.id)) {
    const { business, inbox } = current();
    const plan = planFollowUps(inbox, business, { now: state.manifest.demoNow });
    state.view.set(state.id, {
      custom: [],
      selected: null,
      plan,
      queue: plan.queue,
      rejecting: null,
      marketing: {
        start: formatDate(nextMonday(requireLocal(state.manifest.demoNow))),
        weeks: 4,
        channels: [...(business.marketing?.channels ?? ['facebook'])],
      },
    });
  }
  return state.view.get(state.id);
}

async function loadBundle(id) {
  if (state.bundles.has(id)) return state.bundles.get(id);
  const entry = state.manifest.businesses.find((b) => b.id === id);
  const [business, inbox] = await Promise.all([loadData(entry.profile), loadData(entry.inbox)]);
  const bundle = { business, inbox: inbox.messages };
  state.bundles.set(id, bundle);
  return bundle;
}

// ---------------------------------------------------------------- business card

function renderBusinessCard() {
  const { business } = current();
  const now = requireLocal(state.manifest.demoNow);
  const today = weekdayKey(now);
  const todayText = hoursTextFor(business, today);
  const card = document.getElementById('business-card');
  card.replaceChildren(
    h('div', {},
      h('h2', {}, business.name, h('span', { class: 'chip chip-warn' }, 'Fictional')),
      h('p', { class: 'meta' }, `${business.typeLabel}. ${business.address}.`),
      h('p', { class: 'meta' }, `Hours: ${hoursSummary(business)}.`)),
    h('p', { class: 'clock' },
      h('strong', {}, formatHuman(now)),
      'Demo clock (fixed, so results repeat)',
      h('br'),
      todayText === 'Closed' ? `Closed on ${WEEKDAY_NAMES[now.getUTCDay()]}s` : `Open today ${todayText}`),
  );
}

// ---------------------------------------------------------------- inquiries

function allInquiries() {
  const { inbox } = current();
  return [...viewState().custom, ...inbox];
}

function renderInquiries() {
  const { business } = current();
  const view = viewState();
  const triage = triageInbox(allInquiries(), business, { now: state.manifest.demoNow });
  const items = triage.items;
  if (!view.selected || !items.some((i) => i.inquiry.id === view.selected)) view.selected = items[0]?.inquiry.id ?? null;
  const selected = items.find((i) => i.inquiry.id === view.selected);
  document.getElementById('count-inquiries').textContent = String(items.length);

  const urgentHigh = triage.summary.byPriority.urgent + triage.summary.byPriority.high;
  const list = h('ul', { 'aria-label': 'Messages, most urgent first' }, items.map((item) => {
    const c = item.classification;
    const p = PRIORITY[c.priority];
    return h('li', {}, h('button', {
      class: 'inbox-item',
      type: 'button',
      'aria-current': item.inquiry.id === view.selected ? 'true' : 'false',
      'aria-controls': 'inquiry-detail',
      onclick: () => {
        view.selected = item.inquiry.id;
        renderInquiries();
        document.querySelector(`[data-inquiry="${item.inquiry.id}"]`)?.focus();
      },
      'data-inquiry': item.inquiry.id,
    },
    h('span', { class: 'row' },
      h('span', { class: 'who' }, item.inquiry.from?.name ?? 'Unknown sender'),
      h('span', { class: `chip ${p.chip}` }, p.label)),
    h('span', { class: 'row' },
      h('span', { class: 'small' }, c.displayLabel),
      h('span', { class: 'when' }, item.inquiry.receivedAt ? formatHuman(requireLocal(item.inquiry.receivedAt)) : '')),
    h('span', { class: 'snippet' }, item.inquiry.text),
    c.needsHuman ? h('span', { class: 'flag' }, icon('alert'), 'Needs a person') : null));
  }));

  const textarea = h('textarea', { id: 'try-text', rows: '4', 'aria-describedby': 'try-help', maxlength: '1500' });
  const tryForm = h('form', {
    class: 'try-form card',
    onsubmit: (event) => {
      event.preventDefault();
      const text = textarea.value.trim();
      if (!text) {
        announce('Type or paste a message first.');
        textarea.focus();
        return;
      }
      const id = `yours-${view.custom.length + 1}`;
      view.custom.unshift({ id, text, receivedAt: state.manifest.demoNow, channel: 'Typed in this demo', from: { name: 'You' } });
      view.selected = id;
      renderInquiries();
      announce('Message sorted. The draft reply is on the right.');
    },
  },
  h('label', { for: 'try-text' }, 'Try your own message'),
  h('p', { id: 'try-help', class: 'small muted' }, 'For example: "Do you have anything open Saturday morning?" It is sorted in this tab only. Nothing is stored or sent.'),
  textarea,
  h('div', { class: 'actions' }, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Sort and draft a reply')));

  const panel = document.getElementById('panel-inquiries');
  panel.replaceChildren(
    h('div', { class: 'panel-head' },
      h('h2', {}, 'Inquiries'),
      h('p', {}, 'Each message is sorted by readable rules, given a priority, and flagged when a person must handle it (complaints, refunds, emergencies, health or safety, legal questions, or anything unclear). The draft reply uses only facts from the business profile.')),
    h('div', { class: 'stats' },
      stat(triage.summary.total, 'messages'),
      stat(triage.summary.needsHuman, 'need a person'),
      stat(urgentHigh, 'urgent or high priority'),
      stat(0, 'replies sent (always 0)')),
    h('div', { class: 'inbox-grid' },
      h('div', { class: 'inbox-list' }, list, tryForm),
      selected ? renderInquiryDetail(selected) : h('p', { class: 'muted' }, 'No messages.')),
  );
}

function stat(value, label) {
  return h('div', { class: 'stat' }, h('span', { class: 'value' }, String(value)), h('span', { class: 'label' }, label));
}

function renderInquiryDetail(item) {
  const { business } = current();
  const { inquiry, classification: c, reply } = item;
  const p = PRIORITY[c.priority];
  const prompt = promptControls(() => promptForInquiry(inquiry, business, { now: state.manifest.demoNow }));
  const signals = c.signals.length
    ? h('ul', { class: 'signals' }, c.signals.map((s) => h('li', {},
      h('span', {}, s.label),
      h('code', {}, s.matched),
      h('span', { class: 'weight' }, `+${s.weight} to ${s.category.replace('_', ' / ')}`))))
    : h('p', { class: 'small muted' }, 'No rule matched, so the message is treated as "Other" and sent to a person.');

  const flags = c.needsHuman
    ? h('div', { class: 'notice notice-warn', role: 'note' }, icon('alert'),
      h('div', {}, h('strong', {}, 'A person should handle this one.'),
        h('ul', { class: 'reasons' }, c.humanReasons.map((r) => h('li', {}, r.text)))))
    : h('div', { class: 'notice', role: 'note' }, icon('check'),
      h('div', {}, h('strong', {}, 'No flags raised.'), ' Read the draft once before you send it from your own tools.'));

  return h('article', { id: 'inquiry-detail', class: 'card detail', 'aria-label': `Message from ${inquiry.from?.name ?? 'unknown sender'}` },
    h('div', { class: 'detail-head' },
      h('h3', {}, `From ${inquiry.from?.name ?? 'unknown sender'}`),
      h('p', { class: 'small muted' }, `${inquiry.channel ?? 'Message'}, ${inquiry.receivedAt ? formatHuman(requireLocal(inquiry.receivedAt)) : ''}`)),
    h('blockquote', { class: 'message' }, inquiry.text),
    h('div', { class: 'chips', 'aria-label': 'Classification' },
      h('span', { class: 'chip chip-accent' }, c.displayLabel),
      h('span', { class: `chip ${p.chip}` }, `${p.label} priority`),
      h('span', { class: 'chip chip-muted' }, `${c.confidence} confidence`)),
    flags,
    h('div', { class: 'section' }, h('h4', {}, 'Why it was sorted this way'), signals),
    h('div', { class: 'section' },
      h('h4', {}, 'Draft reply'),
      h('p', { class: 'small muted' }, `Subject: ${reply.subject}. Built only from ${reply.factsUsed.length ? reply.factsUsed.join(', ') : 'the profile'}.`),
      h('pre', { class: 'draft', tabindex: '0', 'aria-label': 'Draft reply' }, reply.body),
      h('div', { class: 'actions' }, prompt.button, copyButton(reply.body, 'Copy draft', 'Draft copied. Remove the DRAFT line once you have approved it.')),
      prompt.preview),
  );
}

// ---------------------------------------------------------------- follow-ups

function renderFollowups(focusId = null) {
  const { business } = current();
  const view = viewState();
  const { plan } = view;
  const summary = queueSummary(view.queue);
  document.getElementById('count-followups').textContent = String(summary.draft);

  const tasks = plan.tasks.map((task) => {
    const item = view.queue.items.find((i) => i.id === task.id);
    return renderTask(task, item, business);
  });

  const panel = document.getElementById('panel-followups');
  panel.replaceChildren(
    h('div', { class: 'panel-head' },
      h('h2', {}, 'Follow-ups'),
      h('p', {}, `Every inquiry becomes a task with a due time. Due times count only ${business.name}'s opening hours${business.emergency?.offered ? ', except emergencies, which use the 24/7 clock' : ''}. Drafts wait here until you approve or reject them.`)),
    h('div', { class: 'stats' },
      stat(summary.draft, 'drafts waiting'),
      stat(summary.approved, 'approved'),
      stat(summary.rejected, 'rejected'),
      stat(summary.sent, 'sent (always 0)')),
    h('div', { class: 'notice', role: 'note' }, icon('info'), h('p', {}, NO_SEND_NOTICE)),
    h('ol', { class: 'task-list', 'aria-label': 'Follow-up tasks by due time' }, tasks),
    plan.skipped.length
      ? h('div', { class: 'card section' },
        h('h3', {}, 'Not turned into tasks'),
        h('ul', { class: 'idea-list' }, plan.skipped.map((s) => {
          const msg = current().inbox.find((m) => m.id === s.inquiryId);
          return h('li', {}, `${msg?.from?.name ?? 'Unknown sender'}: ${s.reason}`);
        })))
      : null,
  );
  if (focusId) document.getElementById(`status-${focusId}`)?.focus();
}

function renderTask(task, item, business) {
  const view = viewState();
  const t = TASK_STATE[task.state] ?? TASK_STATE.scheduled;
  const s = STATUS[item.status];
  const prompt = promptControls(() => promptForFollowUp(task, business));

  let statusControls;
  if (item.status === 'draft' && view.rejecting === task.id) {
    const input = h('input', { type: 'text', id: `reason-${task.id}`, required: true, maxlength: '200', value: 'I will call instead' });
    statusControls = h('form', {
      class: 'reject-form',
      onsubmit: (event) => {
        event.preventDefault();
        try {
          view.queue = rejectDraft(view.queue, task.id, { by: 'You', at: state.manifest.demoNow, reason: input.value });
          view.rejecting = null;
          announce('Draft rejected. Nothing was sent.');
          renderFollowups(task.id);
        } catch (error) {
          announce(error.message);
          input.focus();
        }
      },
    },
    h('label', { for: `reason-${task.id}` }, 'Reason for rejecting', input),
    h('button', { class: 'btn btn-primary', type: 'submit' }, 'Reject draft'),
    h('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { view.rejecting = null; renderFollowups(task.id); } }, 'Cancel'));
  } else if (item.status === 'draft') {
    statusControls = h('div', { class: 'actions' },
      h('button', {
        class: 'btn btn-primary',
        type: 'button',
        onclick: () => {
          view.queue = approveDraft(view.queue, task.id, { by: 'You', at: state.manifest.demoNow });
          announce('Draft approved. Nothing was sent: copy it into your own email or messaging app.');
          renderFollowups(task.id);
        },
      }, icon('check'), 'Approve'),
      h('button', {
        class: 'btn',
        type: 'button',
        onclick: () => {
          view.rejecting = task.id;
          renderFollowups();
          document.getElementById(`reason-${task.id}`)?.focus();
        },
      }, 'Reject'));
  } else if (item.status === 'approved') {
    statusControls = h('div', { class: 'section' },
      h('p', { class: 'small' }, item.nextStep),
      h('div', { class: 'actions' }, copyButton(item.body, 'Copy approved text', 'Approved text copied. Remove the DRAFT line before sending it yourself.')));
  } else {
    statusControls = h('p', { class: 'small muted' }, `Rejected: ${item.history[item.history.length - 1].note}`);
  }

  return h('li', { class: 'card task' },
    h('div', { class: 'task-top' },
      h('div', {},
        h('h3', {}, task.title),
        h('div', { class: 'task-meta' },
          h('span', {}, 'Due ', h('strong', {}, task.dueLabel)),
          h('span', {}, 'Owner: ', h('strong', {}, task.assignee)),
          task.stateLabel ? h('span', {}, task.stateLabel) : null)),
      h('span', { class: `chip ${t.chip}` }, t.label)),
    h('p', { class: 'small muted' }, `Rule: ${task.dueRule}.`),
    task.needsHuman ? h('p', { class: 'flag' }, icon('alert'), `Needs a person: ${task.humanReasons.map((r) => r.text).join(' ')}`) : null,
    h('details', {}, h('summary', {}, 'Show the draft'), h('pre', { class: 'draft', tabindex: '0', 'aria-label': `Draft for ${task.title}` }, item.body)),
    h('div', { class: 'status-line' },
      h('span', { id: `status-${task.id}`, tabindex: '-1', class: `chip ${s.chip}` }, `Status: ${s.label}`),
      statusControls),
    h('div', { class: 'actions' }, prompt.button),
    prompt.preview,
  );
}

// ---------------------------------------------------------------- marketing

function renderMarketing() {
  const { business } = current();
  const view = viewState();
  const m = view.marketing;
  let calendar;
  try {
    calendar = buildContentCalendar(business, { start: m.start, weeks: m.weeks, channels: m.channels });
  } catch (error) {
    announce(error.message);
    m.start = formatDate(nextMonday(requireLocal(state.manifest.demoNow)));
    calendar = buildContentCalendar(business, { start: m.start, weeks: m.weeks, channels: m.channels });
  }
  const startDate = requireLocal(calendar.start);
  const month = startDate.getUTCMonth() + 1;
  const year = startDate.getUTCFullYear();
  const nextMonth = new Date(Date.UTC(year, month, 1));
  const seasonLabel = `${monthName(month)} ${year} and ${monthName(nextMonth.getUTCMonth() + 1)} ${nextMonth.getUTCFullYear()}`;
  const promotions = seasonalPromotions(business, { year, month });
  const ideas = marketingIdeas(business);
  document.getElementById('count-marketing').textContent = String(calendar.entries.length);

  const startInput = h('input', { type: 'date', id: 'mk-start', value: m.start });
  const weeksSelect = h('select', { id: 'mk-weeks' }, [1, 2, 3, 4, 6, 8].map((n) => h('option', { value: String(n), selected: n === m.weeks }, `${n} week${n === 1 ? '' : 's'}`)));
  const channelBoxes = Object.entries(CHANNELS).map(([key, label]) => h('label', {},
    h('input', { type: 'checkbox', value: key, checked: m.channels.includes(key), name: 'channel' }), label));
  const controls = h('form', {
    class: 'controls card',
    'aria-label': 'Calendar settings',
    onchange: () => {
      const channels = channelBoxes.map((l) => l.querySelector('input')).filter((i) => i.checked).map((i) => i.value);
      if (!channels.length) {
        announce('Choose at least one channel.');
        renderMarketing();
        return;
      }
      if (startInput.value) m.start = startInput.value;
      m.weeks = Number(weeksSelect.value);
      m.channels = channels;
      const active = document.activeElement?.id || document.activeElement?.value;
      renderMarketing();
      const again = document.getElementById(active) || document.querySelector(`input[value="${active}"]`);
      again?.focus();
      announce(`Calendar updated: ${m.weeks} week${m.weeks === 1 ? '' : 's'} from ${formatDayHuman(requireLocal(m.start))}.`);
    },
    onsubmit: (event) => event.preventDefault(),
  },
  h('label', { class: 'field', for: 'mk-start' }, 'Start week', startInput),
  h('label', { class: 'field', for: 'mk-weeks' }, 'Length', weeksSelect),
  h('fieldset', {}, h('legend', {}, 'Channels'), h('div', { class: 'checks' }, channelBoxes)));

  const calPrompt = promptControls(() => promptForCalendar(calendar, business), 'Copy ChatGPT prompt for this calendar');
  const table = h('div', { class: 'table-wrap' }, h('table', {},
    h('caption', { class: 'visually-hidden' }, 'Content calendar'),
    h('thead', {}, h('tr', {}, ['Date', 'Channel', 'Type', 'Topic'].map((c) => h('th', { scope: 'col' }, c)))),
    h('tbody', {}, calendar.entries.map((e) => h('tr', {},
      h('td', {}, formatDayHuman(requireLocal(e.date))),
      h('td', {}, e.channelLabel),
      h('td', {}, e.pillarLabel),
      h('td', {}, e.topic))))));

  const posts = calendar.entries.map((entry) => {
    const prompt = promptControls(() => promptForPost(entry, business));
    return h('article', { class: 'card post', 'aria-label': `${entry.channelLabel} post for ${formatDayHuman(requireLocal(entry.date))}` },
      h('div', { class: 'post-meta' },
        h('span', { class: 'chip chip-accent' }, entry.channelLabel),
        h('span', {}, formatDayHuman(requireLocal(entry.date))),
        h('span', {}, entry.pillarLabel)),
      h('pre', { class: 'draft', tabindex: '0', 'aria-label': 'Post draft' }, entry.text),
      h('p', { class: 'small' }, h('strong', {}, 'Photo idea: '), entry.photoIdea),
      entry.notes.length ? h('ul', { class: 'idea-list small muted' }, entry.notes.map((n) => h('li', {}, n))) : null,
      h('div', { class: 'actions' }, prompt.button, copyButton(entry.text, 'Copy post', 'Post copied. Edit it before you publish it yourself.')),
      prompt.preview);
  });

  const seasonPrompt = promptControls(() => promptForSeasonal(promotions, business, { label: seasonLabel }), 'Copy ChatGPT prompt for seasonal ideas');

  document.getElementById('panel-marketing').replaceChildren(
    h('div', { class: 'panel-head' },
      h('h2', {}, 'Marketing'),
      h('p', {}, 'A content calendar and post drafts built from the business profile and US seasonal moments. The mix is seeded, so the same settings always give the same drafts. Nothing is posted anywhere; every post is a draft to edit.')),
    controls,
    h('div', { class: 'stack' },
      h('section', { class: 'card section', 'aria-labelledby': 'cal-title' },
        h('h3', { id: 'cal-title' }, `Calendar: ${formatDayHuman(startDate)} to ${formatDayHuman(requireLocal(calendar.end))}`),
        h('p', { class: 'small muted' }, `${calendar.entries.length} draft posts. Seasonal moments in range: ${calendar.momentsConsidered.map((x) => x.name).join(', ') || 'none'}.`),
        table,
        h('div', { class: 'actions' }, calPrompt.button),
        calPrompt.preview),
      h('section', { 'aria-labelledby': 'posts-title', class: 'section' },
        h('h3', { id: 'posts-title' }, 'Post drafts'),
        h('div', { class: 'post-grid' }, posts)),
      h('section', { class: 'card section', 'aria-labelledby': 'season-title' },
        h('h3', { id: 'season-title' }, `Seasonal ideas: ${seasonLabel}`),
        promotions.length
          ? h('ul', { class: 'idea-list' }, promotions.map((p) => h('li', {}, h('strong', {}, p.season ? `${p.moment}: ` : `${p.moment} (${formatDayHuman(requireLocal(p.date))}): `), p.idea)))
          : h('p', { class: 'muted' }, 'No listed US seasonal moments in this period for this type of business.'),
        promotions.length ? h('p', { class: 'small muted' }, `Before running any of these: ${promotions[0].checks.join(' ')}`) : null,
        h('div', { class: 'actions' }, seasonPrompt.button),
        seasonPrompt.preview),
      h('section', { class: 'card section', 'aria-labelledby': 'ideas-title' },
        h('h3', { id: 'ideas-title' }, `Ongoing ideas for a ${business.typeLabel.toLowerCase()}`),
        h('ul', { class: 'idea-list' }, ideas.map((i) => h('li', {}, h('strong', {}, i.idea), ` ${i.why} `, h('span', { class: 'muted' }, `Effort: ${i.effort.toLowerCase()}.`)))))),
  );
}

// ---------------------------------------------------------------- tabs, picker, startup

const TABS = ['inquiries', 'followups', 'marketing'];

function selectTab(name, { focus = false } = {}) {
  state.tab = name;
  for (const t of TABS) {
    const tab = document.getElementById(`tab-${t}`);
    const panel = document.getElementById(`panel-${t}`);
    const active = t === name;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    panel.hidden = !active;
  }
  if (focus) document.getElementById(`tab-${name}`).focus();
  writeHash();
}

function setupTabs() {
  for (const t of TABS) {
    const tab = document.getElementById(`tab-${t}`);
    tab.addEventListener('click', () => selectTab(t));
    tab.addEventListener('keydown', (event) => {
      const i = TABS.indexOf(t);
      let next = null;
      if (event.key === 'ArrowRight') next = TABS[(i + 1) % TABS.length];
      else if (event.key === 'ArrowLeft') next = TABS[(i - 1 + TABS.length) % TABS.length];
      else if (event.key === 'Home') next = TABS[0];
      else if (event.key === 'End') next = TABS[TABS.length - 1];
      if (next) {
        event.preventDefault();
        selectTab(next, { focus: true });
      }
    });
  }
}

function readHash() {
  const params = new URLSearchParams(location.hash.slice(1));
  return { business: params.get('business'), tab: params.get('tab') };
}

function writeHash() {
  const params = new URLSearchParams({ business: state.id ?? '', tab: state.tab });
  history.replaceState(null, '', `#${params.toString()}`);
}

function renderAll() {
  renderBusinessCard();
  renderInquiries();
  renderFollowups();
  renderMarketing();
}

async function switchBusiness(id) {
  const select = document.getElementById('business-select');
  select.disabled = true;
  try {
    await loadBundle(id);
    state.id = id;
    renderAll();
    writeHash();
    announce(`Showing ${current().business.name}.`);
  } catch (error) {
    announce(error.message);
  } finally {
    select.disabled = false;
  }
}

async function start() {
  setupTabs();
  try {
    state.manifest = await loadData('manifest.json');
    const profiles = await Promise.all(state.manifest.businesses.map((b) => loadData(b.profile)));
    const select = document.getElementById('business-select');
    select.replaceChildren(...profiles.map((p) => h('option', { value: p.id }, `${p.name} (${p.typeLabel.toLowerCase()})`)));
    const fromHash = readHash();
    const ids = state.manifest.businesses.map((b) => b.id);
    const id = ids.includes(fromHash.business) ? fromHash.business : state.manifest.defaultBusiness;
    select.value = id;
    select.addEventListener('change', () => switchBusiness(select.value));
    await loadBundle(id);
    state.id = id;
    renderAll();
    selectTab(TABS.includes(fromHash.tab) ? fromHash.tab : 'inquiries');
    select.disabled = false;
  } catch (error) {
    document.getElementById('panel-inquiries').replaceChildren(
      h('div', { class: 'error-box' },
        h('h2', {}, 'The demo could not load its data'),
        h('p', {}, error.message),
        h('p', { class: 'muted' }, 'If you opened the file directly from disk, run "npm start" and open the address it prints instead. Browsers block module scripts on file:// pages.')));
  }
}

start();
