import assert from 'node:assert/strict'
import { spawnSync, execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { parseReport, checkPatch } from '../src/dashboard/data.js'
import { validators } from '../src/dashboard/render.js'

const image = process.env.CLEANCLONE_TEST_IMAGE?.replace(/^sha256:/, '')
assert.match(image ?? '', /^[a-f0-9]{64}$/)

function makeProject(t, status, launch, lockPresent, lineEnding) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'cc-system-profile-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const root = { name: 'survey-' + randomUUID(), version: '2.7.4' }
  const files = {
    'README.md': [
      '# Sensor dashboard',
      '',
      'Use Node.js 24.',
      '',
      '```sh',
      'npm ci',
      launch,
      '```',
      '',
      'Check `GET http://127.0.0.1:3210/health`. Expect HTTP 200 and `{"ok":true}`.',
      '',
    ].join(lineEnding),
    'package.json':
      JSON.stringify(
        { ...root, private: true, scripts: { start: 'node app.mjs' } },
        null,
        2,
      ) + '\n',
    'app.mjs': `import { createServer } from 'node:http'
const port = Number(process.env.PORT || 3210)
const healthStatus = ${status}
const app = createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json')
  if (req.method !== 'GET' || req.url !== '/health') {
    res.writeHead(404).end(JSON.stringify({ error: 'not found' }))
    return
  }
  res.writeHead(healthStatus).end(JSON.stringify({ ok: healthStatus === 200 }))
})
app.listen(port, '127.0.0.1', () => console.log('Listening on', app.address().port))
`,
  }
  if (lockPresent)
    files['package-lock.json'] =
      JSON.stringify(
        {
          ...root,
          lockfileVersion: 3,
          requires: true,
          packages: { '': root },
        },
        null,
        2,
      ) + '\n'
  for (const [path, bytes] of Object.entries(files))
    fs.writeFileSync(join(dir, path), bytes)
  function snapshot() {
    return Object.fromEntries(
      fs
        .readdirSync(dir)
        .sort()
        .map((path) => [
          path,
          createHash('sha256')
            .update(fs.readFileSync(join(dir, path)))
            .digest('hex'),
        ]),
    )
  }
  return { dir, snapshot, original: snapshot(), readme: files['README.md'] }
}

const cases = [
  {
    label: 'healthy non-fixture package',
    status: 200,
    launch: 'npm start',
    lock: true,
    eol: '\n',
    reason: 'unchanged_verified',
    sequence: ['ready', 'ready'],
  },
  {
    label: 'CRLF correction for custom command',
    status: 200,
    launch: 'npm run preview',
    lock: true,
    eol: '\r\n',
    reason: 'repair_verified',
    sequence: ['script_missing', 'ready', 'ready'],
  },
  {
    label: '418 persists after custom command correction',
    status: 418,
    launch: 'npm run serve',
    lock: true,
    eol: '\n',
    reason: 'status_mismatch',
    sequence: ['script_missing', 'status_mismatch', 'status_mismatch'],
  },
  {
    label: 'new dependency-free package with absent lock',
    status: 200,
    launch: 'npm start',
    lock: false,
    eol: '\n',
    reason: 'repair_verified',
    sequence: ['lock_missing', 'generated', 'ready', 'ready'],
  },
]
for (const c of cases) {
  test(c.label, async (t) => {
    const project = makeProject(t, c.status, c.launch, c.lock, c.eol)
    const started = performance.now()
    function invoke(...args) {
      const child = spawnSync(
        process.execPath,
        ['src/cli.js', 'verify', project.dir, '--image', image, ...args],
        { encoding: 'utf8', timeout: 390000 },
      )
      assert.equal(child.signal, null, child.stderr)
      const report = JSON.parse(child.stdout)
      assert.equal(child.status, report.exitCode)
      return report
    }
    const plan = invoke('--plan')
    assert.equal(plan.reason, 'approval_required')
    assert.deepEqual(plan.runs, [])
    assert.deepEqual(plan.plans.baseline.install, [
      '/opt/npm/bin/npm-cli.js',
      'ci',
      '--offline',
      '--no-audit',
      '--no-fund',
    ])
    const expectedStart =
      c.launch === 'npm start'
        ? ['/opt/npm/bin/npm-cli.js', 'start', '--offline']
        : [
            '/opt/npm/bin/npm-cli.js',
            'run',
            c.launch.split(' ').at(-1),
            '--offline',
          ]
    assert.deepEqual(plan.plans.baseline.start, expectedStart)
    assert.equal(plan.plans.baseline.contract.status, 200)
    assert.equal(plan.plans.baseline.contract.body, '{"ok":true}')
    // Local regression input approval only. Independent release policy is absent.
    // Verify stale trust cannot authorize a different version of the known bytes.
    const grants = ['--trust', plan.plans.baseline.executionDigest]
    fs.writeFileSync(
      join(project.dir, 'README.md'),
      project.readme.replace(
        '# Sensor dashboard',
        '# Updated sensor dashboard',
      ),
    )
    const stale = invoke(...grants)
    assert.equal(stale.reason, 'approval_invalid')
    assert.deepEqual(stale.runs, [])
    fs.writeFileSync(join(project.dir, 'README.md'), project.readme)
    assert.deepEqual(project.snapshot(), project.original)
    let report = invoke(...grants)
    if (!c.lock) {
      assert.equal(report.reason, 'generation_unapproved')
      assert.deepEqual(
        report.runs.map((r) => r.outcome),
        ['lock_missing'],
      )
      assert.equal(fs.existsSync(join(project.dir, 'package-lock.json')), false)
      grants.push('--generate', report.plans.generate.executionDigest)
      report = invoke(...grants)
    }
    if (report.candidate) {
      assert.equal(report.reason, 'approval_required')
      assert.ok(report.runs.every((r) => r.variant !== 'candidate'))
      if (c.launch !== 'npm start') {
        const text = report.candidate.diff
        assert.ok(text.includes('-' + c.launch + c.eol))
        assert.ok(text.includes('+npm start' + c.eol))
      } else assert.match(report.candidate.diff, /\+\+\+ b\/package-lock.json/)
      grants.push('--approve', report.plans.candidate.executionDigest)
      report = invoke(...grants)
    }
    assert.equal(report.reason, c.reason, JSON.stringify(report))
    assert.equal(report.exitCode, c.status === 200 ? 0 : 1)
    assert.deepEqual(
      report.runs.map((r) => r.outcome),
      c.sequence,
    )
    assert.equal(new Set(report.runs.map((r) => r.id)).size, report.runs.length)
    for (const r of report.runs) {
      assert.equal(r.cleanup, 'confirmed')
      assert.equal(r.isolated, true)
      assert.equal(r.approval, r.executionDigest)
      assert.equal(r.environmentDigest, report.environmentDigest)
      assert.equal(r.observedDigest, report.environmentDigest)
      if (r.outcome === 'ready' || r.outcome === 'status_mismatch') {
        assert.ok(r.responses.length >= 3)
        assert.ok(
          r.responses.every(
            (x) =>
              x.attributed &&
              x.status === c.status &&
              x.body.ok === (c.status === 200),
          ),
        )
      }
    }
    const exported = parseReport(JSON.stringify(report), validators)
    await checkPatch(exported)
    assert.equal(exported.verdict, report.verdict)
    assert.deepEqual(project.snapshot(), project.original)
    assert.equal(
      execFileSync(
        'podman',
        ['--remote=false', 'ps', '-aq', '--filter', 'label=io.cleanclone.m1'],
        { encoding: 'utf8' },
      ).trim(),
      '',
    )
    console.log(
      JSON.stringify({
        label: c.label,
        reason: report.reason,
        exit: report.exitCode,
        attempts: report.runs.map((r) => r.outcome),
        http: c.status,
        milliseconds: Math.round(performance.now() - started),
      }),
    )
  })
}
