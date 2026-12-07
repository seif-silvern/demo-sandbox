import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { check, isTestable } from '../scripts/check-spec.mjs';

test('the example spec passes at stage done', () => {
  const r = check('spec/order-export.md', readFileSync('spec/order-export.md', 'utf8'));
  assert.equal(r.kind, 'spec');
  assert.equal(r.ok, true, JSON.stringify(r.findings));
});

test('the bad draft fails with the expected rules', () => {
  const r = check('examples/spec-draft-bad.md', readFileSync('examples/spec-draft-bad.md', 'utf8'), { kind: 'spec', checkLinks: false });
  assert.equal(r.ok, false);
  const ids = new Set(r.findings.map((f) => f.id));
  for (const id of ['C2', 'C3', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7']) assert.ok(ids.has(id), `expected rule ${id}`);
});

test('a criterion or a step cannot rest on a manual check alone', () => {
  const spec = readFileSync('spec/order-export.md', 'utf8')
    .replace(/- AC-5 \([^)]*\):.*/, '- AC-5 (R-2): Given the page, when an agent exports, then the file downloads (manual check in the browser)');
  assert.ok(check('spec/x.md', spec, { checkLinks: false }).findings.some((f) => f.id === 'S3' && /automated test/.test(f.message)));
  const plan = readFileSync('plan/order-export.md', 'utf8');
  for (const how of ['manual check in the browser', 'run `npm run app` and look at it in the browser', 'check by hand', 'look at the page']) {
    const bad = plan.replace(/(- \[[ x]\] S-2 .*?verify: ).*/, (_, head) => head + how);
    assert.ok(check('plan/x.md', bad, { checkLinks: false }).findings.some((f) => f.id === 'P2' && /automated/.test(f.message)), how);
  }
});

test('a note indented under a step is not a step, and a nested step is still checked', () => {
  const plan = readFileSync('plan/order-export.md', 'utf8');
  const under = (line) => check('plan/x.md', plan.replace(/^(- \[[ x]\] S-2 .*)$/m, (m) => `${m}\n  ${line}`), { checkLinks: false }).findings.filter((f) => f.id === 'P2');
  assert.deepEqual(under('- builder note 2026-11-24: tried twice, see the report'), []);
  assert.ok(under('- [ ] S-9 a step with nothing to prove it').length > 0);
});

test('a vague acceptance criterion is blocking', () => {
  // A regex is used instead of an exact string: the demo sandbox changes AC-5's threshold, and this test also runs there.
  const good = readFileSync('spec/order-export.md', 'utf8').replace(/- AC-5 \([^)]*\):.*/, '- AC-5 (R-2): Given a customer, when they export, then it is fast');
  const r = check('spec/x.md', good, { checkLinks: false });
  assert.ok(r.findings.some((f) => f.id === 'S3' && /vague/.test(f.message)));
});

test('a single "when" is not a scenario', () => {
  // a measurable value is enough on its own
  assert.equal(isTestable('AC-1: the export completes within 5 s at p95'), true);
  assert.equal(isTestable('AC-2: the CSV holds 5 000 items'), true);
  // Given/When/Then needs at least two of the three to be a scenario
  assert.equal(isTestable('AC-3: Given a support agent, when they export, then a CSV is produced'), true);
  assert.equal(isTestable('AC-4: the export starts when the agent clicks'), false);
  assert.equal(isTestable('AC-5: the order is exported'), false);
  // and the blocking finding says so
  const text = readFileSync('spec/order-export.md', 'utf8')
    .replace(/- AC-5 \([^)]*\):.*/, '- AC-5 (R-2): the CSV is produced when a support agent asks for it');
  const r = check('spec/x.md', text, { checkLinks: false });
  assert.ok(r.findings.some((f) => f.id === 'S3' && /not testable/.test(f.message)));
});

test('size limits: a spec with too many requirements gets minor findings, never a blocking one', () => {
  let s = readFileSync('spec/order-export.md', 'utf8');
  // Add 6 requirements (10 in total) and 9 acceptance criteria (14 in total) to the worked example, all well formed.
  const extraR = Array.from({ length: 6 }, (_, i) => `- R-${5 + i}: constraint ${5 + i} holds within 5 s`).join('\n');
  const extraA = Array.from({ length: 9 }, (_, i) => `- AC-${6 + i} (R-${5 + (i % 6)}): Given a customer, when they export, then constraint ${5 + (i % 6)} holds within 5 s`).join('\n');
  s = s.replace('\n## Acceptance criteria', `\n${extraR}\n## Acceptance criteria`);
  s = s.replace('\n## Non-functional requirements', `\n${extraA}\n## Non-functional requirements`);
  const r = check('spec/x.md', s, { checkLinks: false });
  assert.equal(r.ok, true, JSON.stringify(r.findings));
  const width = r.findings.filter((f) => f.id === 'S8');
  assert.equal(width.length, 2, JSON.stringify(width));
  assert.ok(width.some((f) => /requirements/.test(f.message)) && width.some((f) => /acceptance criteria/.test(f.message)));
  // the worked example itself has no finding
  assert.equal(check('spec/order-export.md', readFileSync('spec/order-export.md', 'utf8')).findings.length, 0);
});

test('draft stage downgrades the fresh-agent test to minor', () => {
  // The Approval is set back to pending, as in a draft: an approved spec with no recorded critic run is refused at every stage (S9).
  const text = readFileSync('spec/order-export.md', 'utf8').replace('- [x] spec-critic', '- [ ] spec-critic').replace(/## Approval\n.*/, '## Approval\npending');
  assert.equal(check('spec/x.md', text, { checkLinks: false }).ok, false);
  assert.equal(check('spec/x.md', text, { checkLinks: false, stage: 'draft' }).ok, true);
});

test('intent: untrusted source needs triaged-by, plan: steps need AC and verify', () => {
  const intent = readFileSync('intent/order-export.md', 'utf8').replace(/trusted \(conversation.*\)/, 'untrusted (ticket #42)');
  assert.ok(check('intent/x.md', intent, { kind: 'intent' }).findings.some((f) => f.id === 'I1'));
  // "triaged-by: pending" is fine on a draft, and refused once the Decision says accepted
  const pending = intent.replace('(ticket #42)', '(ticket #42), triaged-by: pending');
  assert.ok(check('intent/x.md', pending, { kind: 'intent', stage: 'draft' }).findings.some((f) => f.id === 'I1'));
  assert.ok(!check('intent/x.md', pending.replace(/accepted by .*/, 'pending (2026-08-20)'), { kind: 'intent', stage: 'draft' }).findings.some((f) => f.id === 'I1'));
  // A regex is used instead of an exact string: the plan's verify commands change with the demo app.
  const plan = readFileSync('plan/order-export.md', 'utf8').replace(/\(AC-4\)\. verify: `[^`]+`/, '');
  const r = check('plan/x.md', plan, { kind: 'plan' });
  assert.ok(r.findings.filter((f) => f.id === 'P2').length >= 2);
});

test('gate fields hold one value: the template list of choices is a placeholder', async () => {
  const { gateState } = await import('../scripts/check-spec.mjs');
  assert.equal(gateState('pending | accepted by @po on YYYY-MM-DD | closed by @po on YYYY-MM-DD (reason)').state, 'template');
  assert.equal(gateState('pending (2026-09-14)').state, 'pending');
  assert.equal(gateState('accepted by @po-jean on 2026-08-21').state, 'decided');
  assert.equal(gateState('yes, go ahead').state, 'unclear');
  const tpl = readFileSync('templates/intent.md', 'utf8');
  assert.ok(check('intent/x.md', tpl, { kind: 'intent', stage: 'draft' }).findings.some((f) => f.id === 'I2'));
});

test('a spec records its approval, and --stage approved requires it', () => {
  const spec = readFileSync('spec/order-export.md', 'utf8');
  assert.equal(check('spec/order-export.md', spec, { stage: 'approved' }).ok, true);
  const pending = spec.replace(/## Approval\n.*/, '## Approval\npending');
  assert.equal(check('spec/x.md', pending, { checkLinks: false }).ok, true);
  assert.ok(check('spec/x.md', pending, { checkLinks: false, stage: 'approved' }).findings.some((f) => f.id === 'S9'));
  // approved without a recorded critic run is refused at every stage
  const unticked = spec.replace('- [x] spec-critic', '- [ ] spec-critic');
  assert.ok(check('spec/x.md', unticked, { checkLinks: false, stage: 'draft' }).findings.some((f) => f.id === 'S9' && f.severity === 'blocking'));
});
