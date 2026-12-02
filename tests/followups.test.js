import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_TRANSITIONS, ApprovalError, NO_SEND_NOTICE, SENDING_ENABLED, addBusinessMinutes, approveDraft,
  createApprovalQueue, editDraft, firstResponseDue, planFollowUps, queueSummary, rejectDraft, DEFAULT_FOLLOWUP_RULES,
} from '../src/core/followups.js';
import { formatLocal } from '../src/core/util.js';
import { DEMO_NOW, bundle } from './helpers.js';

const brightline = bundle('brightline-hair-studio');
const northfield = bundle('northfield-heating-cooling');

test('business minutes skip closed days and evenings', () => {
  // Brightline is closed on Mondays: a Monday-evening message starts counting at Tuesday 10:00.
  assert.equal(formatLocal(addBusinessMinutes('2026-11-30T19:42', 120, brightline.business)), '2026-12-01T12:00');
  // Friday closes at 19:00 and Saturday opens at 09:00: 30 minutes Friday, 30 minutes Saturday.
  assert.equal(formatLocal(addBusinessMinutes('2026-12-04T18:30', 60, brightline.business)), '2026-12-05T09:30');
  // Saturday close (17:00) to Tuesday open, skipping Sunday and Monday.
  assert.equal(formatLocal(addBusinessMinutes('2026-12-05T16:00', 90, brightline.business)), '2026-12-08T10:30');
});

test('emergencies use the 24/7 clock only where the business runs an emergency line', () => {
  const rule = DEFAULT_FOLLOWUP_RULES.emergency;
  assert.equal(formatLocal(firstResponseDue('2026-12-01T05:48', rule, northfield.business)), '2026-12-01T06:03');
  // Brightline has no emergency line, so the same rule counts opening hours.
  assert.equal(formatLocal(firstResponseDue('2026-12-01T05:48', rule, brightline.business)), '2026-12-01T10:15');
});

test('job applications are due by closing time on the third business day', () => {
  const due = firstResponseDue('2026-12-01T09:02', DEFAULT_FOLLOWUP_RULES.job_application, brightline.business);
  assert.equal(formatLocal(due), '2026-12-04T19:00');
});

test('the plan creates reply tasks, check-back tasks and skips likely spam', () => {
  const plan = planFollowUps(brightline.inbox, brightline.business, { now: DEMO_NOW });
  const ids = plan.tasks.map((t) => t.id);
  assert.ok(ids.includes('bl-01-reply'));
  assert.ok(ids.includes('bl-01-check-back'), 'booking requests get a check-back task');
  assert.ok(!ids.some((id) => id.startsWith('bl-07')), 'spam gets no task');
  assert.deepEqual(plan.skipped.map((s) => s.inquiryId), ['bl-07']);
  const checkBack = plan.tasks.find((t) => t.id === 'bl-01-check-back');
  assert.equal(checkBack.due, '2026-12-03T11:00');
  const sorted = [...plan.tasks].sort((a, b) => a.due.localeCompare(b.due));
  assert.deepEqual(plan.tasks.map((t) => t.id), sorted.map((t) => t.id));
});

test('task states are relative to the demo clock', () => {
  const plan = planFollowUps(northfield.inbox, northfield.business, { now: DEMO_NOW });
  const emergency = plan.tasks.find((t) => t.id === 'nf-01-reply');
  assert.equal(emergency.state, 'overdue');
  assert.match(emergency.stateLabel, /^overdue by /);
  assert.ok(plan.tasks.some((t) => t.state === 'due-today'));
  assert.ok(plan.tasks.some((t) => t.state === 'upcoming'));
});

test('custom rules change due dates, and unknown rule names are rejected', () => {
  const fast = planFollowUps(brightline.inbox, brightline.business, { now: DEMO_NOW, rules: { booking: { respond: { minutes: 30 } } } });
  assert.equal(fast.tasks.find((t) => t.id === 'bl-01-reply').due, '2026-12-01T10:30');
  assert.throws(() => planFollowUps([], brightline.business, { rules: { bookings: {} } }), /Unknown follow-up rule/);
});

test('approval queue: draft can become approved or rejected, and both are final', () => {
  const queue = createApprovalQueue([{ id: 'a', title: 'A', draft: { subject: 's', body: 'b' } }, { id: 'b', title: 'B', draft: { subject: 's', body: 'b' } }]);
  assert.deepEqual(ALLOWED_TRANSITIONS.draft, ['approved', 'rejected']);
  const approved = approveDraft(queue, 'a', { by: 'Owner', at: DEMO_NOW });
  assert.equal(approved.items[0].status, 'approved');
  assert.equal(approved.items[0].nextStep, NO_SEND_NOTICE);
  assert.equal(approved.items[0].sent, false);
  assert.equal(queue.items[0].status, 'draft', 'the original queue is not mutated');
  assert.throws(() => rejectDraft(approved, 'a', { reason: 'changed my mind' }), ApprovalError);
  assert.throws(() => approveDraft(approved, 'a'), ApprovalError);
  const rejected = rejectDraft(approved, 'b', { reason: 'Will call instead' });
  assert.equal(rejected.items[1].status, 'rejected');
  assert.throws(() => approveDraft(rejected, 'b'), ApprovalError);
  assert.deepEqual(queueSummary(rejected), { total: 2, draft: 0, approved: 1, rejected: 1, sent: 0 });
});

test('rejecting needs a reason, edits only apply to drafts, and unknown ids fail', () => {
  const queue = createApprovalQueue([{ id: 'a', title: 'A', draft: { subject: 's', body: 'b' } }]);
  assert.throws(() => rejectDraft(queue, 'a', { reason: '  ' }), /reason is required/);
  const edited = editDraft(queue, 'a', 'new text');
  assert.equal(edited.items[0].body, 'new text');
  assert.equal(edited.items[0].status, 'draft');
  assert.equal(edited.items[0].history.length, 2);
  assert.throws(() => editDraft(approveDraft(queue, 'a'), 'a', 'late edit'), /already approved/);
  assert.throws(() => approveDraft(queue, 'missing'), /No draft with id/);
});

test('sending is disabled and the queue never reports anything as sent', () => {
  assert.equal(SENDING_ENABLED, false);
  const plan = planFollowUps(northfield.inbox, northfield.business, { now: DEMO_NOW });
  let queue = plan.queue;
  for (const item of queue.items) queue = approveDraft(queue, item.id);
  assert.equal(queueSummary(queue).approved, queue.items.length);
  assert.equal(queueSummary(queue).sent, 0);
  assert.ok(queue.items.every((i) => i.sent === false));
});
