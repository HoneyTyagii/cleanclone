import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { prepare } from '../src/repair.js'
import { digest } from '../src/manifest.js'
import { operationDigest, operationPlan } from '../src/operation.js'
import { flags, limits } from '../src/controls.js'
import * as gate from '../tools/evaluations.mjs'

// Synthetic unit-test vectors only. Use locally prepared bytes and fixed test
// constants for the expected plan, never a report as a source of grants.
function vector(name) {
  const root = 'examples/' + name
  const revision = 'a'.repeat(40)
  const environment = digest('synthetic worker')
  const image = 'b'.repeat(64)
  const analysis = {}
  const { baseline, generation, candidate } = prepare(root, analysis)
  const grant = {
    source: baseline.sourceDigest,
    patch: candidate?.patchDigest,
    lock: generation && digest(generation.lock),
  }
  const policy = {
    revision,
    environment,
    image,
    expires: Date.now() + 600000,
    fixtures: { [name]: grant },
  }
  const plans = {}
  for (const input of [baseline, generation, candidate].filter(Boolean)) {
    const argvDigest = digest(['synthetic argv'])
    const plan = operationPlan(input, argvDigest, digest)
    const executionDigest = operationDigest(
      environment,
      input.variant,
      input.sourceDigest,
      input.failure,
      input.patchDigest,
      plan,
      digest,
    )
    grant[input.variant] = { argvDigest, executionDigest }
    plans[input.variant] = {
      ...plan,
      executionDigest,
      environmentDigest: environment,
    }
  }
  const worker = {
    imageId: image,
    limits,
    flags: [...flags, '--hostname=cc-control'],
    policy: 'closed-m3-v1',
    host: { rootless: true, security: { selinux: 'enforcing' } },
  }
  const manifest = digest('synthetic manifest')
  const expected = gate.planEvaluation(policy, revision, name, root)
  const preflight = {
    worker,
    image: manifest,
    environmentDigest: environment,
    plans: { baseline: plans.baseline },
    approvalFormat: 'verify-m3-v2',
    mode: 'verify',
    exitCode: 2,
    reason: 'approval_required',
    verdict: 'blocked',
    runs: [],
    ...analysis,
  }
  const report = JSON.parse(fs.readFileSync('demo/' + name + '.json'))
  Object.assign(
    report,
    structuredClone({
      ...analysis,
      plans,
      worker,
      image: manifest,
      environmentDigest: environment,
      approvalFormat: 'verify-m3-v2',
    }),
  )
  for (const run of report.runs) {
    run.observedDigest = run.environmentDigest = environment
    run.approval = run.executionDigest = grant[run.variant].executionDigest
  }
  const validate = (r) =>
    gate.validateEvaluation(expected, preflight, {
      stdout: JSON.stringify(r),
      status: r.exitCode,
    })
  return { report, validate }
}

for (const name of [
  'already-correct',
  'missing-lock',
  'stale-script',
  'undeclared-import',
  'bad-health',
]) {
  test('complete evidence and external bindings required for ' + name, () => {
    const { report, validate } = vector(name)
    assert.equal(validate(report).reason, report.reason)
    for (const mutate of [
      (r) => (r.cleanup = 'uncertain'),
      (r) => (r.runs.at(-1).isolated = 'false'),
      (r) => (r.runs.at(-1).limits.memory = 1),
      (r) => (r.runs.at(-1).egressDenied = false),
      (r) => delete r.runs.at(-1).probe,
      (r) => (r.runs.at(-1).observedDigest = digest('other')),
      (r) => (r.runs.at(-1).approval = digest('other')),
      (r) => (r.runs.at(-1).install = '0'),
      (r) => (r.runs.at(-1).cleanup = 'uncertain'),
      (r) => (r.worker.imageId = 'f'.repeat(64)),
      (r) => (r.contract.status = 500),
      (r) => (r.approvalFormat = undefined),
      (r) => (r.plans.baseline.workspaceDigest = digest('other')),
      (r) => (r.comparison.baseline = 'other'),
      (r) => r.runs.pop(),
    ]) {
      const changed = structuredClone(report)
      mutate(changed)
      assert.throws(() => validate(changed), String(mutate))
    }
  })
}

for (const [label, mutate] of [
  [
    'skipped probes',
    (r) => {
      for (const run of r.runs.slice(-2))
        Object.assign(run, {
          listener: false,
          probe: 'skipped',
          probeAttempted: false,
          responses: [],
          isolated: 'false',
        })
    },
  ],
  [
    'substituted diff with fresh digest',
    (r) => {
      r.candidate.diff = r.candidate.diff.replace(
        '+npm start',
        '+npm run different',
      )
      r.candidate.patchDigest = digest(r.candidate.diff)
    },
  ],
  [
    'substituted workspace',
    (r) => (r.plans.candidate.workspaceDigest = digest('other')),
  ],
  ['substituted command', (r) => (r.plans.candidate.start[1] = 'test')],
  ['unattributed HTTP', (r) => (r.runs[1].responses[0].attributed = false)],
  ['wrong failure status', (r) => (r.runs[1].responses[0].status = 404)],
  ['missing HTTP evidence', (r) => (r.runs[2].responses = [])],
  ['contradictory launch', (r) => (r.runs[1].launch = 'skipped')],
  ['reused attempt', (r) => (r.runs[2].id = r.runs[1].id)],
]) {
  test('expected failures reject ' + label, () => {
    const { report, validate } = vector('bad-health')
    validate(report)
    mutate(report)
    assert.throws(() => validate(report))
  })
}

for (const name of ['stale-script', 'bad-health']) {
  test('A2 current-format external gate rejects impossible probe timing for ' + name, () => {
    const { report, validate } = vector(name)
    validate(report)
    report.runs[1].finished = report.runs[1].started
    assert.throws(() => validate(report))
  })
}
