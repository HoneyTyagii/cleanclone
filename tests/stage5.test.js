import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { local } from '../src/scan/acquire.js'
import { analyze } from '../src/scan/analyze.js'
import { prepare } from '../src/repair.js'
import { verifiedEvidence } from '../src/verify.js'
import { parseReport } from '../src/dashboard/data.js'
import { validators } from '../src/dashboard/render.js'

const parse = (r) => parseReport(JSON.stringify(r), validators)
const demo = (name) => JSON.parse(fs.readFileSync('demo/' + name + '.json'))
const cli = (...args) =>
  spawnSync(process.execPath, ['src/cli.js', ...args], { encoding: 'utf8' })
const base = 'examples/already-correct'
const readme = fs.readFileSync(join(base, 'README.md'), 'utf8')
const setup = readme.split('Check `GET')[0]
function temp(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'cc-review-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return root
}
function inspect(doc, code) {
  const snapshot = local(base)
  snapshot.files.set('README.md', doc)
  if (code) snapshot.files.set('app.mjs', code)
  return analyze(snapshot, { node: '24', npm: '11' })
}

for (const [label, doc] of [
  ['alternative', readme.replace('200', '200 or 503')],
  ['repeated status', readme.replace('200', '200 or HTTP 503')],
  [
    'negation',
    readme.replace('Check', 'Do not check').replace('Expect', 'Never expect'),
  ],
  ['negated status', readme.replace('Expect', 'Do not expect')],
  ['alternative on next line', readme + 'Alternatively expect HTTP 503.\n'],
  ['separate alternative', readme + '\nOr 503.\n'],
  ['split negation', readme.replace('Check', 'Do not\nCheck')],
  ['alternative body', readme.trimEnd() + ' Or `{"ok":false}`.\n'],
]) {
  test('A1 rejects ' + label + ' before any approval plan', (t) => {
    const dir = temp(t)
    fs.cpSync(base, dir, { recursive: true })
    fs.writeFileSync(join(dir, 'README.md'), doc)
    const result = cli('verify', dir, '--image', 'a'.repeat(64), '--plan')
    const r = JSON.parse(result.stdout)
    assert.equal(result.status, 2)
    assert.deepEqual(r.runs, [])
    assert.deepEqual(r.plans, {})
    assert.equal(r.reason, 'lifecycle_unsupported')
    assert.ok(r.findings.some((f) => f.code === 'health_ambiguous'))
    assert.equal(r.contract.path, undefined)
  })
}
test('A1 accepts a single affirmative statement with a short JSON clause', (t) => {
  const dir = temp(t)
  fs.cpSync(base, dir, { recursive: true })
  fs.writeFileSync(
    join(dir, 'README.md'),
    readme.replace('the JSON object ', '').replaceAll('\n', '\r\n'),
  )
  assert.equal(prepare(dir, {}).baseline.contract.status, 200)
})

for (const [label, mutate] of [
  ['zero duration', (a) => (a.finished = a.started)],
  ['reversed', (a) => (a.finished = '2000-01-01T00:00:00.000Z')],
  ['invalid date', (a) => (a.started = '2026-02-30T00:00:00.000Z')],
  [
    'overlap',
    (a, b) => Object.assign(b, { started: a.started, finished: a.finished }),
  ],
  [
    'probe beyond finish',
    (a) =>
      (a.finished = new Date(
        Date.parse(a.started) + a.samples[2] - 10,
      ).toISOString()),
  ],
  [
    'adjacent samples too close',
    (a) => {
      a.samples[1] = a.responses[1].elapsed = a.samples[0] + 1
    },
  ],
  ['timeout on success', (a) => (a.probeElapsed = 15001)],
  ['missing baseline time', (a, b, first) => (first.started = '')],
]) {
  test('A2 rejects ' + label + ' in verified and portable evidence', () => {
    const r = demo('stale-script')
    mutate(r.runs[1], r.runs[2], r.runs[0])
    assert.equal(verifiedEvidence(r), false)
    assert.throws(() => parse(r))
  })
}
test('A2 adjacent intervals may share a millisecond boundary', () => {
  const r = demo('stale-script')
  r.runs[2].started = r.runs[1].finished
  assert.ok(verifiedEvidence(parse(r)))
})
test('A2 CLI refuses to write standalone HTML for an impossible interval', (t) => {
  const dir = temp(t)
  const r = demo('already-correct')
  r.runs[0].finished = r.runs[0].started
  fs.writeFileSync(join(dir, 'case.json'), JSON.stringify(r))
  assert.equal(cli('report', join(dir, 'case.json')).status, 3)
  assert.equal(fs.existsSync(join(dir, 'case.html')), false)
})

for (const code of [
  'function read(module) { return module.id }',
  'export function module() {}; module.name',
  'try {} catch ({message: exports}) { console.log(exports) }',
  '{ const [__dirname] = []; console.log(__dirname) }',
  'function read() { if (true) { var module = {} } return module.id }',
  'const load = (require) => require("local")',
  'for (const module of []) { module.id }',
]) {
  test('A3 local wrapper binding in ' + code, () => {
    assert.deepEqual(inspect(setup, code).findings, [])
  })
}
test('A3 a shadowed reference cannot hide an unbound sibling', () => {
  const code =
    'function read(module) { return module.id }\nfunction other(x) { return module.id }'
  assert.deepEqual(
    inspect(setup, code).findings.map((f) => [f.code, f.line]),
    [['unsupported_import', 2]],
  )
})
test('A3 a local require parameter does not import a CommonJS dependency', () => {
  const input = local(base)
  input.files.set('README.md', setup)
  input.files.set(
    'app.cjs',
    'function read(require) { return require("local") }\nrequire("absent")',
  )
  input.files.set(
    'package.json',
    input.files.get('package.json').replace('app.mjs', 'app.cjs'),
  )
  const r = analyze(input, { node: '24', npm: '11' })
  assert.deepEqual(
    r.findings.map((f) => [f.code, f.line]),
    [['undeclared_dependency', 2]],
  )
})

for (const [tool, version, code] of [
  ['Node.js', '22', 'node_conflict'],
  ['npm', '<10', 'npm_conflict'],
]) {
  test('A4 reads fenced prerequisite for ' + tool, () => {
    const doc =
      '## Requirements\n\n```text\n' +
      tool +
      ' ' +
      version +
      '\n```\n\n' +
      setup
    const r = inspect(doc)
    assert.ok(r.findings.some((f) => f.code === code && f.line === 4))
  })
}
test('A4 text examples and lockfile format notes do not declare runtimes', () => {
  const doc =
    '## Requirements\n~~~text\nnpm v2/v3 locks\n~~~\n## Examples\n~~~text\nNode.js 22\n~~~\n' +
    setup
  assert.deepEqual(inspect(doc).findings, [])
})

for (const status of [204, 304, 503]) {
  test('A5 JSON response with status ' + status, () => {
    const source = fs
      .readFileSync(join(base, 'app.mjs'), 'utf8')
      .replace('healthStatus = 200', 'healthStatus = ' + status)
    const doc = readme
      .replace('HTTP 200', 'HTTP ' + status)
      .replace('true', 'false')
    assert.deepEqual(
      inspect(doc, source).findings.map((f) => f.code),
      status === 503 ? [] : ['health_mismatch'],
    )
  })
}
test('A6 relabeling healthy responses cannot establish a failed repair', () => {
  const r = demo('stale-script')
  Object.assign(r, {
    verdict: 'failed',
    exitCode: 1,
    reason: 'status_mismatch',
  })
  for (const run of r.runs.slice(1)) run.outcome = r.reason
  assert.throws(() => parse(r))
})
for (const [label, change] of [
  ['false status', (r) => (r.runs[1].responses[0].status = 200)],
  ['no attribution', (r) => (r.runs[2].responses[0].attributed = false)],
  [
    'late response',
    (r) =>
      (r.runs[1].finished = new Date(
        Date.parse(r.runs[1].started) + 1000,
      ).toISOString()),
  ],
  ['uncertain cleanup', (r) => (r.runs[1].cleanup = 'uncertain')],
  ['wrong baseline', (r) => (r.runs[0].install = 1)],
  ['wrong comparison', (r) => (r.comparison.repeats[1] = 'ready')],
]) {
  test('A6 failed verdict rejects ' + label, () => {
    const r = demo('bad-health')
    assert.deepEqual(parse(parse(r)), parse(r))
    change(r)
    assert.throws(() => parse(r))
  })
}
test('A7 redact credential-shaped path metadata after hashing and before publication', (t) => {
  const root = temp(t)
  const project = join(root, 'copy')
  fs.cpSync(base, project, { recursive: true })
  const marker = 'gh' + 'p_synthetic_canary'
  const entry = marker + '.mjs'
  fs.renameSync(join(project, 'app.mjs'), join(project, entry))
  const pkg = join(project, 'package.json')
  fs.writeFileSync(pkg, fs.readFileSync(pkg, 'utf8').replace('app.mjs', entry))
  fs.appendFileSync(join(project, entry), '\nmodule.id\n')
  fs.writeFileSync(join(project, marker), '')
  fs.writeFileSync(
    join(project, '.env.example'),
    'API_KEY=synthetic-private-value',
  )
  const out = join(root, 'out')
  const result = cli('scan', project, '--json', '--out', out)
  assert.equal(result.status, 2)
  const r = JSON.parse(result.stdout)
  assert.equal(r.source.digest, local(project).source.digest)
  assert.ok(r.source.paths.includes('README.md'))
  assert.equal(r.findings[0].code, 'unsupported_import')
  const file = join(out, 'report.json')
  assert.equal(cli('report', file).status, 0)
  for (const data of [
    result.stdout,
    fs.readFileSync(file, 'utf8'),
    fs.readFileSync(join(out, 'report.html'), 'utf8'),
    cli('scan', project, '--out', join(root, 'human')).stdout,
  ])
    assert.doesNotMatch(data, /synthetic_canary|synthetic-private-value/)
})

for (const name of ['stale-script', 'bad-health']) {
  test(
    'closed ' + name + ' evidence agrees with the displayed runtime and entry',
    () => {
      const original = demo(name)
      assert.equal(parse(original).contract.entry, 'app.mjs')
      for (const mutate of [
        (r) => (r.contract.entry = 'other.mjs'),
        (r) => (r.target.node = '18'),
        (r) => (r.target.npm = '8'),
      ]) {
        const copy = structuredClone(original)
        mutate(copy)
        assert.throws(() => parse(copy))
      }
    },
  )
}

for (const [label, prose, before] of [
  ['bare choice', '200 or 503.'],
  ['negated assumption', 'Never assume 200.'],
  ['standalone status', '503 is sufficient.'],
  ['bare alternative', 'A 503 is also acceptable.'],
  ['alternate route', 'Alternatively check GET /status and expect 503.'],
  ['alternate range', 'Any 2xx status is acceptable.'],
  ['inverted claim', '200 is forbidden.'],
  ['different status in prose', 'The service can also send 503.'],
  ['equivalent outcome', 'A 503 works too.'],
  ['incidental negation', 'If the database is not running, accept 503.'],
  ['rejected status', 'Reject 200.'],
  ['inverted decision', 'Treat 200 as an error.'],
  ['contradictory interpretation', 'An HTTP 200 response means failure.'],
  ['split status list', 'Allowed status codes:\n\n- 200\n- 503'],
  ['negated success', 'Never expect a 200 response.'],
  ['other section', '## Deployment\n\nThe readiness endpoint must return 204.'],
  ['multiple allowed statuses', 'Valid responses include 200, 202 and 503.'],
  ['formatted alternative', 'An **HTTP 502** counts as success.'],
  ['wrapped negation', 'The health check should\nnot return 200.'],
  ['negation after status', 'A 200 response is not expected.'],
  ['separate list item', '## Accepted statuses\n\n- 200\n- 201'],
  ['different paragraph before GET', 'The expected status is 202.', true],
  [
    'conflict in troubleshooting',
    '## Troubleshooting\n\nFor readiness, also accept 503.',
  ],
  ['two paragraphs', '## Readiness\n\nAccept either response.\n\n200 or 503.'],
  ['rejected health check', 'Do not use this health check for readiness.'],
]) {
  test('A1 cross-paragraph rejection: ' + label, (t) => {
    const doc = before ? prose + '\n\n' + readme : readme + '\n' + prose + '\n'
    const dir = temp(t)
    fs.cpSync(base, dir, { recursive: true })
    fs.writeFileSync(join(dir, 'README.md'), doc)
    const scan = inspect(doc)
    const result = cli('verify', dir, '--image', 'a'.repeat(64), '--plan')
    const r = JSON.parse(result.stdout)
    assert.equal(result.status, 2)
    assert.equal(r.verdict, 'blocked')
    assert.deepEqual(r.runs, [])
    assert.deepEqual(r.plans, {})
    assert.equal(r.candidate, null)
    assert.equal(r.reason, 'lifecycle_unsupported')
    for (const report of [scan, r]) {
      assert.ok(report.findings.some((f) => f.code === 'health_ambiguous'))
      assert.equal(report.contract.status, undefined)
      assert.equal(report.contract.path, undefined)
    }
  })
}

for (const prose of [
  '## Troubleshooting\n\nIf HTTP 503 appears, check the logs and retry.',
  '## Troubleshooting\n\nIf HTTP 503 occurs, you should restart the service.',
  '## Troubleshooting\n\nIf the health check fails, inspect the logs.',
  'HTTP 503 should not be accepted.',
  'If /health returns HTTP 503, retry after startup.',
  '## Troubleshooting\n\nIf you see HTTP 503, check logs or restart.',
  '## Troubleshooting\n\nGET /missing returns HTTP 404.',
  '## Errors\n\nHTTP 404 means the requested route does not exist.',
  '## Troubleshooting\n\nThe proxy may return HTTP 502 during startup.',
  '## Login\n\nExpect HTTP 401 from /login without credentials.',
  'A 503 response is not acceptable.',
  'Readiness requires HTTP 200.',
  'Allow 500 ms between retries.',
  '## Notes\n\nThe status page lists 200 active users.',
]) {
  test(
    'A1 preserves consistent instructions with ' + prose.split('\n').at(-1),
    (t) => {
      const dir = temp(t)
      fs.cpSync(base, dir, { recursive: true })
      const doc = readme + '\n' + prose + '\n'
      fs.writeFileSync(join(dir, 'README.md'), doc)
      assert.deepEqual(inspect(doc).findings, [])
      assert.equal(prepare(dir, {}).baseline.contract.status, 200)
    },
  )
}
