import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { parseReport, maxBytes, checkPatch } from '../src/dashboard/data.js'
import { validators, page } from '../src/dashboard/render.js'
import { verifiedEvidence } from '../src/verify.js'
import { local } from '../src/scan/acquire.js'

const parse = (obj) => parseReport(JSON.stringify(obj), validators)
const demo = (name) => JSON.parse(fs.readFileSync('demo/' + name + '.json'))
const cli = (...args) =>
  spawnSync(process.execPath, ['src/cli.js', ...args], { encoding: 'utf8' })
for (const [name, reason] of Object.entries({
  'stale-script': 'repair_verified',
  'already-correct': 'unchanged_verified',
  'missing-lock': 'repair_verified',
  'bad-health': 'status_mismatch',
  'undeclared-import': 'manual_review_required',
})) {
  test('recorded evidence matches reviewed snapshot ' + name, () => {
    const r = parse(demo(name))
    assert.equal(r.reason, reason)
    assert.equal(r.source.digest, local('examples/' + name, true).source.digest)
    assert.equal(verifiedEvidence(r), r.exitCode === 0)
    assert.deepEqual(parse(r), r)
    assert.ok(r.runs.every((a) => a.cleanup === 'confirmed'))
  })
}
test('reject malformed, oversized and inconsistent imports', () => {
  for (const text of [
    '{',
    'null',
    ' '.repeat(maxBytes + 1),
    '{"schemaVersion":1}',
  ])
    assert.throws(() => parseReport(text, validators))
  for (const change of [
    (r) => (r.exitCode = 1),
    (r) => r.runs.pop(),
    (r) => (r.runs[2].listener = 'false'),
    (r) => (r.runs[0].probe = 'ready'),
    (r) => (r.runs[1].samples[0] = 800),
    (r) => (r.runs[2].id = r.runs[1].id),
    (r) => (r.comparison.repeats[1] = 'failed'),
  ]) {
    const r = demo('stale-script')
    change(r)
    assert.throws(() => parse(r))
  }
})
test('exclude raw logs, worker paths and injected secret values', async () => {
  const r = demo('stale-script')
  r.worker.host.log = 'private-canary'
  r.findings[0].action = 'TOKEN=private-canary'
  r.findings[0].path = '/home/private-canary'
  r.findings[0].inference = 'https://user:private-canary@example.com'
  r.findings[0].evidence = '</script><img>'
  const html = await page({ Report: parse(r) })
  assert.doesNotMatch(html, /private-canary|<img>/)
  assert.match(html, /script-src 'sha256-/)
})
test('render real static CLI report next to JSON once, privately and independently of scan exit', (t) => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'cc-html-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const result = cli(
    'scan',
    'examples/bad-health',
    '--json',
    '--out',
    join(dir, 'scan'),
  )
  assert.equal(result.status, 1)
  const file = join(dir, 'scan/report.json')
  const html = join(dir, 'scan/report.html')
  const made = cli('report', file)
  assert.equal(made.status, 0)
  assert.match(made.stdout, /scan findings .*exit 1/)
  assert.equal(fs.statSync(html).mode & 511, 384)
  const bytes = fs.readFileSync(html)
  assert.equal(cli('report', file).status, 3)
  assert.deepEqual(fs.readFileSync(html), bytes)
  assert.equal(cli('report').status, 3)
  fs.writeFileSync(join(dir, 'bad.json'), '{')
  assert.equal(cli('report', join(dir, 'bad.json')).status, 3)
})
test('doctor CLI errors preserve the source exit and schema', () => {
  const r = JSON.parse(cli('doctor', '--unknown').stdout)
  assert.equal(parse(r).exitCode, 3)
  assert.throws(() => parse({ ...r, exitCode: 0 }))
})

test('changed proposal cannot keep the recorded patch digest', async () => {
  const r = demo('stale-script')
  r.candidate.diff += 'changed'
  await assert.rejects(checkPatch(r))
})

for (const [name, mutate] of [
  ['runtime', (r) => (r.runs[1].node = 'v18.0.0')],
  ['memory', (r) => (r.runs[1].limits.memory = 8589934592)],
  ['plan', (r) => (r.plans.candidate.contract.status = 503)],
  ['body', (r) => (r.runs[1].responses[0].body.extra = 'unexpected')],
])
  test('review: reject contradictory ' + name + ' before projection', () => {
    const r = demo('stale-script')
    mutate(r)
    assert.equal(verifiedEvidence(r), false)
    assert.throws(() => parse(r))
  })
test('review: normalize canaries and path delimiters before rendering', async () => {
  const r = demo('stale-script')
  r.findings[0].action = 'ghp\u0000_SYNTHETIC_CANARY_ONLY'
  r.findings[0].evidence = 'Read(/home/synthetic-canary/config)'
  const out = parse(r)
  assert.doesNotMatch(JSON.stringify(out), /canary/i)
  assert.doesNotMatch(await page({ Report: out }), /canary/i)
})
test('review: scan errors render and retain exit 3', () => {
  const r = JSON.parse(cli('scan').stdout)
  assert.equal(parse(r).exitCode, 3)
  assert.throws(() => parse({ ...r, reason: 'scan_complete' }))
})
test('review: scan requirements and names survive', () => {
  const r = JSON.parse(
    cli('scan', 'examples/stale-script', '--target-node', '22', '--json')
      .stdout,
  )
  assert.deepEqual(parse(r).contract.requirements, r.contract.requirements)
  assert.deepEqual(parse(r).contract.environment, ['PORT'])
})

import { digest } from '../src/manifest.js'
for (const [name, change] of [
  [
    'candidate launch',
    (r) => (r.plans.candidate.start = ['npm', 'run', 'does-not-exist']),
  ],
  ['baseline command', (r) => (r.plans.baseline.start[2] = 'other')],
  ['unsafe install', (r) => r.plans.candidate.install.pop()],
  [
    'identical workspaces',
    (r) =>
      (r.plans.candidate.workspaceDigest = r.plans.baseline.workspaceDigest),
  ],
  [
    'reused grants',
    (r) => {
      const grant = r.plans.baseline.executionDigest
      r.plans.candidate.executionDigest = grant
      for (const a of r.runs.slice(1)) a.approval = a.executionDigest = grant
    },
  ],
  [
    'different repair',
    (r) => {
      r.candidate.diff = r.candidate.diff.replace(
        '+npm start',
        '+npm run does-not-exist',
      )
      r.candidate.patchDigest = digest(r.candidate.diff)
    },
  ],
  [
    'misplaced correction',
    (r) => {
      r.candidate.diff = r.candidate.diff.replaceAll('6,3', '7,3')
      r.candidate.patchDigest = digest(r.candidate.diff)
    },
  ],
  ['missing command evidence', (r) => delete r.contract.commands],
])
  test('final review rejects ' + name, () => {
    const r = demo('stale-script')
    change(r)
    assert.equal(verifiedEvidence(r), false)
    assert.throws(() => parse(r))
  })
test('final review ties generated lock to approved bytes', () => {
  const r = demo('missing-lock')
  r.candidate.diff = r.candidate.diff.replaceAll('1.0.0', '2.0.0')
  r.candidate.patchDigest = digest(r.candidate.diff)
  assert.equal(verifiedEvidence(r), false)
  assert.throws(() => parse(r))
})
for (const prefix of ['+', '-', ' ', '--- ', '+++ ', '--- a/', '+++ b/'])
  test(
    'final review rejects private patch content after ' +
      JSON.stringify(prefix),
    () => {
      const r = {
        schemaVersion: 1,
        mode: 'verify',
        verdict: 'blocked',
        reason: 'approval_required',
        exitCode: 2,
        plans: {},
        runs: [],
      }
      const diff = prefix + '/home/cc-synthetic-private-canary/config\n'
      r.candidate = {
        diff,
        corrects: 'script_missing',
        patchDigest: digest(diff),
      }
      assert.throws(() => parse(r))
    },
  )

test('CLI refuses unsafe diff payloads before writing HTML and preserves genuine recorded repairs', (t) => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'cc-review-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  for (const [key, content] of Object.entries({
    add: '+/home/cc-private-canary/config',
    remove: '-C:\\Users\\cc-private-canary\\config',
    context: ' /home/cc-private-canary/config',
    header: '+++ b//home/cc-private-canary/config',
    credential: '+ghp\u0000_SYNTHETIC_CANARY_ONLY',
  })) {
    const r = demo('stale-script')
    Object.assign(r, {
      verdict: 'blocked',
      reason: 'approval_required',
      exitCode: 2,
      runs: [],
      plans: {},
    })
    r.candidate.diff =
      '--- a/README.md\n+++ b/README.md\n@@ -1 +1 @@\n' + content + '\n'
    r.candidate.patchDigest = digest(r.candidate.diff)
    const file = join(dir, key + '.json')
    fs.writeFileSync(file, JSON.stringify(r))
    assert.equal(cli('report', file).status, 3)
    assert.ok(!fs.existsSync(join(dir, key + '.html')))
  }
  for (const name of ['missing-lock', 'stale-script']) {
    const file = join(dir, name + '.json')
    fs.copyFileSync('demo/' + name + '.json', file)
    assert.equal(cli('report', file).status, 0)
    const html = fs.readFileSync(join(dir, name + '.html'), 'utf8')
    const saved = JSON.parse(html.match(/id="data">([^<]+)/)[1]).records.Report
    assert.deepEqual(saved, demo(name))
  }
})

test('scan response keys cannot bypass credential filtering or Boolean types', (t) => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'cc-response-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const r = JSON.parse(
    cli(
      'scan',
      'examples/already-correct',
      '--out',
      join(dir, 'scan'),
      '--json',
    ).stdout,
  )
  for (const expected of [
    { ready: 'false' },
    { 'private/path': true },
    { ['gh' + 'p_canary']: false },
    { ['a'.repeat(51)]: false },
    { 'field\nname': true },
  ]) {
    r.contract.expected = expected
    assert.throws(() => parse(r))
  }
  r.contract.expected = JSON.parse(
    '{"__proto__":false,"constructor":true,"db":false}',
  )
  const result = parse(r).contract.expected
  assert.deepEqual(result, r.contract.expected)
  assert.equal(Object.getPrototypeOf(result), Object.prototype)
})
