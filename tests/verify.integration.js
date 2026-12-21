import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync, execFileSync } from 'node:child_process'
import { local } from '../src/scan/acquire.js'
import { digest } from '../src/manifest.js'

const image = process.env.CLEANCLONE_TEST_IMAGE?.replace(/^sha256:/, '')
assert.match(image ?? '', /^[a-f0-9]{64}$/)
// Trusted local regression inputs only. Check the reviewed revision before granting each test operation.
const inputs = {
  'already-correct': [
    'ea7408c54f2cd90782cd2112a08dd1496d743d02faa501ca8271d9ff25fecd0c',
    'unchanged_verified',
    0,
  ],
  'stale-script': [
    'a566901599d6d8a3f2abb786012cb0b43e024ee9b2000d4ebf412d58bf005fda',
    'repair_verified',
    0,
  ],
  'missing-lock': [
    'a1d4bc81e251486f4fef294a4b87ac112fbac194081c016d0b8470dcdcb501f8',
    'repair_verified',
    0,
  ],
  'undeclared-import': [
    '3f9c6c26732b15ef235ae82d1ddd7c42678afd909c000c3bc080859174eee274',
    'manual_review_required',
    1,
  ],
  'bad-health': [
    'dc84c43251f8ed738e569617ca710aa9a4e27331a97648f04cacd836e675daf8',
    'status_mismatch',
    1,
  ],
}
function invoke(name, args, fault) {
  const root = 'examples/' + name
  const source = 'sha256:' + inputs[name][0]
  assert.equal(local(root, true).source.digest, source)
  const cmd = [
    ...(fault ? ['--import', './tests/verify-faults.mjs'] : []),
    'src/cli.js',
    'verify',
    root,
    '--image',
    image,
    ...args,
  ]
  const result = spawnSync(process.execPath, cmd, {
    timeout: 390000,
    encoding: 'utf8',
    env: { ...process.env, CC_VERIFY_FAULT: fault },
  })
  assert.equal(result.signal, null, result.stderr)
  const report = JSON.parse(result.stdout)
  assert.equal(report.exitCode, result.status)
  assert.equal(report.source.digest, source)
  assert.equal(local(root, true).source.digest, source)
  return report
}
function plan(name) {
  const report = invoke(name, ['--plan'])
  assert.equal(report.reason, 'approval_required')
  assert.deepEqual(report.runs, [])
  return ['--trust', report.plans.baseline.executionDigest]
}
function empty() {
  assert.equal(
    execFileSync(
      'podman',
      ['--remote=false', 'ps', '-aq', '--filter', 'label=io.cleanclone.m1'],
      { encoding: 'utf8' },
    ).trim(),
    '',
  )
}
test('invalid approval creates no runs', () => {
  const result = invoke('already-correct', [
    '--trust',
    'sha256:' + '0'.repeat(64),
  ])
  assert.equal(result.reason, 'approval_invalid')
  assert.deepEqual(result.runs, [])
  empty()
})
for (const [name, [, reason, exit]] of Object.entries(inputs)) {
  test('closed local workflow for ' + name, async () => {
    const grants = plan(name)
    let report = invoke(name, grants)
    if (name === 'missing-lock') {
      assert.equal(report.reason, 'generation_unapproved')
      assert.equal(report.candidate, null)
      assert.deepEqual(
        report.runs.map((r) => r.outcome),
        ['lock_missing'],
      )
      assert.equal(report.runs[0].probe, 'skipped')
      grants.push('--generate', report.plans.generate.executionDigest)
      report = invoke(name, grants)
      assert.equal(report.runs[1].outcome, 'generated')
    }
    if (['missing-lock', 'stale-script', 'bad-health'].includes(name)) {
      assert.equal(report.reason, 'approval_required', JSON.stringify(report))
      assert.ok(report.runs.every((r) => r.variant !== 'candidate'))
      assert.equal(report.candidate.patchDigest, digest(report.candidate.diff))
      assert.match(
        report.candidate.diff,
        name === 'missing-lock'
          ? /\+\+\+ b\/package-lock.json/
          : /\-npm run dev\n\+npm start/,
      )
      const patch = report.candidate.patchDigest
      grants.push('--approve', report.plans.candidate.executionDigest)
      report = invoke(name, grants)
      assert.equal(report.candidate.patchDigest, patch)
      assert.equal(
        report.comparison.baseline,
        name === 'missing-lock' ? 'lock_missing' : 'script_missing',
      )
      assert.equal(
        report.runs.filter((r) => r.variant === 'candidate').length,
        2,
      )
    } else assert.equal(report.candidate, null)
    assert.equal(report.reason, reason, JSON.stringify(report))
    assert.equal(report.exitCode, exit)
    const { parseReport, checkPatch } = await import('../src/dashboard/data.js')
    const { validators } = await import('../src/dashboard/render.js')
    const portable = parseReport(JSON.stringify(report), validators)
    await checkPatch(portable)
    assert.equal(portable.verdict, report.verdict)
    assert.deepEqual(
      parseReport(JSON.stringify(portable), validators),
      portable,
    )
    if (exit === 0 && report.candidate) {
      const changed = structuredClone(portable)
      changed.plans.candidate.workspaceDigest = digest('changed')
      assert.equal(verifiedEvidence(changed), false)
      assert.throws(() => parseReport(JSON.stringify(changed), validators))
    }
    const runs = report.runs
    assert.equal(new Set(runs.map((r) => r.id)).size, runs.length)
    for (const r of runs) {
      assert.equal(r.approval, r.executionDigest)
      assert.equal(r.observedDigest, report.environmentDigest)
      assert.equal(r.cleanup, 'confirmed')
      assert.ok(r.intact && r.emptyTree && r.isolated)
    }
    if (name === 'undeclared-import') {
      assert.equal(runs.length, 1)
      assert.equal(runs[0].probe, 'skipped')
    } else {
      assert.equal(runs.at(-1).executionDigest, runs.at(-2).executionDigest)
      for (const r of runs.slice(-2)) {
        assert.ok(r.listener && r.responses.length >= 3)
        assert.ok(
          r.responses.every(
            (x) =>
              x.attributed &&
              x.status === (exit ? 503 : 200) &&
              x.body.ok === !exit,
          ),
        )
        if (exit) assert.ok(r.responses.at(-1).elapsed >= 14000)
        else assert.ok(r.samples[2] - r.samples[0] >= 1000)
      }
    }
    console.log(
      JSON.stringify({
        name,
        reason,
        exit,
        environment: report.environmentDigest,
        runs: runs.map((r) => ({
          id: r.id,
          started: r.started,
          execution: r.executionDigest,
          outcome: r.outcome,
          count: r.responses?.length,
          span: r.responses?.at(-1).elapsed - r.responses?.[0].elapsed,
          cleanup: r.cleanup,
        })),
      }),
    )
    empty()
  })
}
test('safe drift after the first pass stops the repeat', () => {
  const report = invoke('already-correct', plan('already-correct'), 'drift')
  assert.equal(report.reason, 'environment_drift')
  assert.equal(report.runs.length, 1)
  assert.equal(report.verdict, 'inconclusive')
  empty()
})
test('persistent removal failure blocks new execution until reconciliation', () => {
  const args = plan('already-correct')
  try {
    for (const count of [1, 0]) {
      const report = invoke('already-correct', args, 'remove')
      assert.equal(report.reason, 'cleanup_failed')
      assert.equal(report.cleanup, 'uncertain')
      assert.equal(report.runs.length, count)
    }
  } finally {
    plan('already-correct')
    empty()
  }
})

test('another source and operation cannot reuse a baseline grant', () => {
  const args = plan('stale-script')
  const changed = invoke('already-correct', args)
  assert.equal(changed.reason, 'approval_invalid')
  assert.deepEqual(changed.runs, [])
  const candidate = invoke('stale-script', [...args, '--approve', args[1]])
  assert.equal(candidate.reason, 'approval_invalid')
  assert.deepEqual(
    candidate.runs.map((r) => r.variant),
    ['baseline'],
  )
  const lock = plan('missing-lock')
  const generation = invoke('missing-lock', [...lock, '--generate', lock[1]])
  assert.equal(generation.reason, 'approval_invalid')
  assert.deepEqual(
    generation.runs.map((r) => r.outcome),
    ['lock_missing'],
  )
  empty()
})

import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
test('review: 204 records attempted launch and attributed status mismatch', (t) => {
  const root = fs.mkdtempSync(join(tmpdir(), 'cc-status-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  assert.equal(
    local('examples/already-correct', true).source.digest,
    'sha256:' + inputs['already-correct'][0],
  )
  fs.cpSync('examples/already-correct', root, { recursive: true })
  const file = join(root, 'app.mjs')
  fs.writeFileSync(
    file,
    fs
      .readFileSync(file, 'utf8')
      .replace('healthStatus = 200', 'healthStatus = 204'),
  )
  const call = (...args) =>
    JSON.parse(
      spawnSync(
        process.execPath,
        ['src/cli.js', 'verify', root, '--image', image, ...args],
        { encoding: 'utf8', timeout: 100000 },
      ).stdout,
    )
  const r = call('--trust', call('--plan').plans.baseline.executionDigest)
  assert.equal(r.reason, 'status_mismatch')
  assert.equal(r.exitCode, 1)
  assert.equal(r.runs.length, 1)
  const [run] = r.runs
  assert.notEqual(run.launch, 'skipped')
  assert.equal(run.probe, 'status_mismatch')
  assert.ok(
    run.responses.length >= 3 &&
      run.responses.every((x) => x.status === 204 && x.attributed),
  )
  assert.equal(run.cleanup, 'confirmed')
  empty()
})
test('review: invalid second probe controls cannot verify', () => {
  const report = invoke(
    'already-correct',
    plan('already-correct'),
    'string-controls',
  )
  assert.equal(report.exitCode, 2)
  assert.equal(report.runs.length, 2)
  empty()
})

import { verifiedEvidence } from '../src/verify.js'
test('review: only a complete consistent success report validates', () => {
  const r = invoke('already-correct', plan('already-correct'))
  assert.equal(r.verdict, 'verified')
  assert.ok(verifiedEvidence(r))
  for (const mutate of [
    (x) => x.runs.pop(),
    (x) => (x.runs[1].id = x.runs[0].id),
    (x) => (x.runs[1].listener = 'false'),
    (x) => (x.runs[1].intact = 'false'),
    (x) => (x.runs[1].emptyTree = 'false'),
    (x) => (x.runs[1].observedDigest = 'sha256:' + '0'.repeat(64)),
    (x) => (x.runs[0].launch = 'skipped'),
    (x) => (x.runs[0].probe = 'skipped'),
    (x) => (x.runs[1].responses[2].body.ok = false),
    (x) => (x.comparison.repeats[1] = 'status_mismatch'),
    (x) => (x.cleanup = 'uncertain'),
    (x) => delete x.runs[1].probeAttempted,
    (x) => delete x.source.digest,
  ]) {
    const altered = structuredClone(r)
    mutate(altered)
    assert.equal(verifiedEvidence(altered), false, String(mutate))
  }
})

test('review: genuine doctor span checked before reporting', (t) => {
  const root = fs.mkdtempSync(join(tmpdir(), 'cc-m4-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const cli = (...args) =>
    spawnSync(process.execPath, ['src/cli.js', ...args], { encoding: 'utf8' })
  const grant = JSON.parse(
    cli('doctor', '--image', image, '--plan').stdout,
  ).executionDigest
  const doctor = JSON.parse(
    cli('doctor', '--image', image, '--approve', grant).stdout,
  )
  assert.equal(doctor.verdict, 'feasible')
  const render = (name, r) => {
    const file = join(root, name + '.json')
    fs.writeFileSync(file, JSON.stringify(r))
    return cli('report', file).status
  }
  assert.equal(render('doctor', doctor), 0)
  doctor.runs[0].samples = [1, 2, 3]
  assert.equal(render('invalid', doctor), 3)
})
test('review: genuine M3 CRLF plan renders', (t) => {
  const root = fs.mkdtempSync(join(tmpdir(), 'cc-crlf-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.cpSync('examples/stale-script', root, { recursive: true })
  const file = join(root, 'README.md')
  const health = fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .find((l) => l.includes('GET'))
  fs.writeFileSync(
    file,
    [health, '', '~~~sh', 'npm ci', 'npm run dev', '~~~'].join('\r\n'),
  )
  const cli = (...args) =>
    spawnSync(process.execPath, ['src/cli.js', ...args], { encoding: 'utf8' })
  const r = JSON.parse(cli('verify', root, '--image', image, '--plan').stdout)
  assert.equal(r.reason, 'approval_required')
  const json = join(root, 'report.json')
  fs.writeFileSync(json, JSON.stringify(r))
  assert.equal(cli('report', json).status, 0)
  const html = fs.readFileSync(join(root, 'report.html'), 'utf8')
  const data = JSON.parse(html.match(/id="data">([^<]+)/)[1])
  assert.equal(data.records.Report.candidate.diff, r.candidate.diff)
})

test('final review binds source and workspace hashes even when plan and run grants agree', () => {
  const report = invoke('already-correct', plan('already-correct'))
  assert.ok(verifiedEvidence(report))
  for (const change of [
    (r) => (r.source.digest = digest('other')),
    (r) => (r.plans.baseline.workspaceDigest = digest('other')),
    (r) => delete r.plans.baseline.argvDigest,
    (r) => {
      const grant = digest('other')
      r.plans.baseline.executionDigest = grant
      for (const run of r.runs) run.executionDigest = run.approval = grant
    },
  ]) {
    const r = structuredClone(report)
    change(r)
    assert.equal(verifiedEvidence(r), false)
  }
})
