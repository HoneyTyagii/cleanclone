// Trusted worker only. The operator supplies policy outside the reviewed checkout.
// This command never derives a grant from the worker under test.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { join, sep } from 'node:path'
import { prepare } from '../src/repair.js'
import { validateRun } from '../src/verify.js'
import { flags, expectedObservation } from '../src/controls.js'
import { digest } from '../src/manifest.js'
import { operationDigest, operationPlan } from '../src/operation.js'
import { parseReport } from '../src/dashboard/data.js'
import { validators } from '../src/dashboard/render.js'

const fixtures = {
  'already-correct': ['unchanged_verified', 'ready', 'ready'],
  'stale-script': ['repair_verified', 'script_missing', 'ready', 'ready'],
  'missing-lock': [
    'repair_verified',
    'lock_missing',
    'generated',
    'ready',
    'ready',
  ],
  'undeclared-import': ['manual_review_required', 'undeclared_dependency'],
  'bad-health': [
    'status_mismatch',
    'script_missing',
    'status_mismatch',
    'status_mismatch',
  ],
}
const deadline = 390000
const hash = /^sha256:[a-f0-9]{64}$/

export function planEvaluation(policy, revision, name, root) {
  assert.match(revision, /^[a-f0-9]{40}$/)
  assert.equal(policy.revision, revision)
  assert.ok(
    Number.isSafeInteger(policy.expires) &&
      policy.expires > Date.now() + deadline,
  )
  assert.match(policy.image, /^[a-f0-9]{64}$/)
  assert.match(policy.environment, hash)
  assert.ok(Object.hasOwn(fixtures, name))
  const grant = policy.fixtures[name]
  const analysis = {}
  const { baseline, generation, candidate, diff } = prepare(root, analysis)
  const plans = {}
  assert.equal(grant.source, baseline.sourceDigest)
  assert.equal(grant.patch, candidate?.patchDigest)
  assert.equal(grant.lock, generation && digest(generation.lock))
  const args = ['--image', policy.image]
  for (const [input, flag] of [
    [baseline, '--trust'],
    [generation, '--generate'],
    [candidate, '--approve'],
  ]) {
    if (!input) continue
    const { variant, sourceDigest, failure, patchDigest } = input
    const { argvDigest, executionDigest } = grant[variant]
    assert.match(argvDigest, hash)
    const plan = operationPlan(input, argvDigest, digest)
    assert.equal(
      operationDigest(
        policy.environment,
        variant,
        sourceDigest,
        failure,
        patchDigest,
        plan,
        digest,
      ),
      executionDigest,
    )
    plans[variant] = {
      ...plan,
      executionDigest,
      environmentDigest: policy.environment,
    }
    args.push(flag, executionDigest)
  }
  const repair = candidate
    ? {
        diff,
        patchDigest: grant.patch,
        corrects: generation ? 'lock_missing' : 'script_missing',
      }
    : null
  const attempts = [baseline, generation, candidate, candidate].filter(Boolean)
  if (!candidate && !baseline.failure) attempts.push(baseline)
  return {
    name,
    args,
    plans,
    analysis,
    repair,
    attempts,
    image: policy.image,
    environment: policy.environment,
  }
}

export function authorize(policy, revision, name, root) {
  return planEvaluation(policy, revision, name, root).args
}

// Compare the empty-worker preflight with the protected plan before release.
// No approval is copied from this worker or from an evaluation result.
function checkPreflight(expected, preflight) {
  assert.equal(preflight.mode, 'verify')
  assert.equal(preflight.approvalFormat, 'verify-m3-v2')
  assert.equal(preflight.reason, 'approval_required')
  assert.equal(preflight.verdict, 'blocked')
  assert.equal(preflight.exitCode, 2)
  assert.deepEqual(preflight.runs, [])
  assert.equal(preflight.environmentDigest, expected.environment)
  assert.deepEqual(preflight.plans, { baseline: expected.plans.baseline })
  assert.equal(preflight.source.digest, expected.analysis.source.digest)
  assert.match(preflight.image, hash)
  const { worker } = preflight
  assert.equal(worker.imageId, expected.image)
  assert.equal(worker.policy, 'closed-m3-v1')
  assert.equal(worker.host.rootless, true)
  assert.equal(worker.host.security.selinux, 'enforcing')
  assert.deepEqual(worker.limits, expectedObservation.limits)
  assert.deepEqual(worker.flags, [...flags, '--hostname=cc-control'])
}

export function validateEvaluation(expected, preflight, child) {
  checkPreflight(expected, preflight)
  assert.ok(!child.error && !child.signal)
  // Validate raw data before the portable view strips fields or shortens commands.
  const r = JSON.parse(child.stdout)
  const [reason, ...outcomes] = fixtures[expected.name]
  const successful = reason.endsWith('_verified')
  assert.equal(child.status, successful ? 0 : 1)
  assert.equal(r.exitCode, child.status)
  assert.equal(r.mode, 'verify')
  assert.equal(r.approvalFormat, 'verify-m3-v2')
  assert.equal(r.verdict, successful ? 'verified' : 'failed')
  assert.equal(r.reason, reason)
  assert.equal(r.cleanup, 'confirmed')
  assert.ok(!Object.hasOwn(r, 'error') && !Object.hasOwn(r, 'drift'))
  for (const [key, value] of Object.entries(expected.analysis))
    assert.deepEqual(r[key], value)
  assert.equal(r.environmentDigest, expected.environment)
  assert.equal(r.image, preflight.image)
  assert.deepEqual(r.worker, preflight.worker)
  assert.deepEqual(r.candidate, expected.repair)
  assert.deepEqual(r.plans, expected.plans)
  assert.deepEqual(r.comparison, {
    baseline: outcomes[0],
    repeats: outcomes.length === 1 ? [] : outcomes.slice(-2),
  })
  assert.equal(r.runs.length, expected.attempts.length)
  assert.equal(new Set(r.runs.map((a) => a.id)).size, r.runs.length)
  let previous = 0
  for (const [i, run] of r.runs.entries()) {
    const input = expected.attempts[i]
    const plan = expected.plans[input.variant]
    assert.match(run.id, /^[a-f0-9-]{36}$/)
    assert.equal(run.started, new Date(run.started).toISOString())
    assert.equal(run.finished, new Date(run.finished).toISOString())
    assert.ok(
      Date.parse(run.started) >= previous &&
        Date.parse(run.finished) >= Date.parse(run.started),
    )
    previous = Date.parse(run.finished)
    assert.equal(run.variant, input.variant)
    assert.equal(run.outcome, outcomes[i])
    assert.equal(run.executionDigest, plan.executionDigest)
    assert.equal(run.approval, plan.executionDigest)
    assert.equal(run.environmentDigest, expected.environment)
    assert.equal(run.observedDigest, expected.environment)
    assert.equal(run.cleanup, 'confirmed')
    assert.equal(run.node, expectedObservation.node)
    assert.equal(run.npm, expectedObservation.npm)
    assert.deepEqual(run.limits, expectedObservation.limits)
    assert.deepEqual(
      [
        run.restricted,
        run.mounts,
        run.storage,
        run.loopbackOnly,
        run.egressDenied,
      ],
      expectedObservation.controls,
    )
    assert.ok(Object.hasOwn(run, 'launch') && Object.hasOwn(run, 'probe'))
    assert.ok(validateRun(run, input))
    if (run.outcome === 'status_mismatch') {
      assert.ok(
        run.responses.every(
          (sample) => sample.status === 503 && sample.body?.ok === false,
        ),
      )
    }
  }
  return parseReport(child.stdout, validators)
}

export function checkRecords(records) {
  assert.equal(records.length, 15)
  assert.equal(new Set(records.map((r) => r.environment)).size, 1)
  const ids = new Set()
  for (const [name, [reason, ...outcomes]] of Object.entries(fixtures)) {
    const group = records.filter((r) => r.name === name)
    assert.equal(group.length, 3)
    for (const r of group) {
      assert.match(r.environment, hash)
      assert.match(r.source, hash)
      assert.equal(r.source, group[0].source)
      assert.equal(r.patch, group[0].patch)
      if (outcomes.includes('script_missing') || outcomes.includes('generated'))
        assert.match(r.patch, hash)
      else assert.equal(r.patch, undefined)
      assert.equal(r.reason, reason)
      const success = reason.endsWith('_verified')
      assert.equal(r.exit, success ? 0 : 1)
      assert.equal(r.verdict, success ? 'verified' : 'failed')
      assert.deepEqual(
        r.runs.map((a) => a.outcome),
        outcomes,
      )
      for (const [i, run] of r.runs.entries()) {
        assert.match(run.id, /^[a-f0-9-]{36}$/)
        assert.ok(!ids.has(run.id))
        ids.add(run.id)
        assert.equal(run.cleanup, 'confirmed')
        if (['ready', 'status_mismatch'].includes(run.outcome)) {
          assert.ok(Number.isSafeInteger(run.count) && run.count >= 3)
        } else assert.equal(run.count, undefined)
        assert.match(run.execution, hash)
        assert.equal(run.execution, group[0].runs[i].execution)
        if (i && outcomes[i] === outcomes[i - 1])
          assert.equal(run.execution, r.runs[i - 1].execution)
      }
    }
  }
}

function trusted() {
  const file = fs.realpathSync(process.argv[2])
  assert.ok(!file.startsWith(fs.realpathSync('.') + sep))
  const stat = fs.statSync(file)
  assert.ok(stat.isFile() && stat.size <= 65536 && !(stat.mode & 0o022))
  assert.ok([0, process.getuid()].includes(stat.uid))
  const policy = JSON.parse(fs.readFileSync(file))
  const git = (...args) =>
    execFileSync('git', args, { encoding: 'utf8' }).trim()
  const revision = git('rev-parse', 'HEAD')
  assert.equal(git('status', '--porcelain', '--untracked-files=all'), '')
  execFileSync(process.execPath, ['tools/check.mjs'])
  const records = []
  for (let round = 1; round <= 3; round++) {
    for (const name of Object.keys(fixtures)) {
      const root = fs.mkdtempSync(join(tmpdir(), 'cc-approved-'))
      try {
        fs.cpSync(join('examples', name), root, { recursive: true })
        const expected = planEvaluation(policy, revision, name, root)
        const planChild = spawnSync(
          process.execPath,
          ['src/cli.js', 'verify', root, '--image', policy.image, '--plan'],
          { timeout: 60000, encoding: 'utf8' },
        )
        assert.equal(planChild.status, 2)
        const preflight = JSON.parse(planChild.stdout)
        checkPreflight(expected, preflight)
        assert.ok(policy.expires > Date.now() + deadline)
        const child = spawnSync(
          process.execPath,
          ['src/cli.js', 'verify', root, ...expected.args],
          { timeout: deadline, encoding: 'utf8' },
        )
        const r = validateEvaluation(expected, preflight, child)
        const record = {
          revision,
          round,
          name,
          source: r.source.digest,
          patch: r.candidate?.patchDigest,
          environment: r.environmentDigest,
          exit: r.exitCode,
          verdict: r.verdict,
          reason: r.reason,
          runs: r.runs.map((a) => ({
            id: a.id,
            execution: a.executionDigest,
            outcome: a.outcome,
            started: a.started,
            cleanup: a.cleanup,
            count: a.responses?.length,
            probe: a.probe,
            status: a.responses?.at(-1)?.status,
            elapsed: a.responses?.at(-1)?.elapsed,
          })),
        }
        console.log(JSON.stringify(record))
        records.push(record)
      } finally {
        fs.rmSync(root, { recursive: true, force: true })
      }
    }
  }
  checkRecords(records)
  const ids = execFileSync('podman', [
    '--remote=false',
    'ps',
    '-aq',
    '--filter',
    'label=io.cleanclone.m1',
  ])
  assert.equal(ids.length, 0)
  assert.ok(
    !fs
      .readdirSync(join(homedir(), '.cleanclone-m1'))
      .some((f) => f.startsWith('owner.json')),
  )
}

if (import.meta.main) {
  try {
    trusted()
  } catch {
    console.error(
      'Trusted evaluation gate failed or blocked. Check reviewed grants, worker and private records.',
    )
    process.exitCode = 2
  }
}
