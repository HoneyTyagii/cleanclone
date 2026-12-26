import Ajv from 'ajv'
import schema from './verify.schema.json' with { type: 'json' }
import {
  failedReport,
  validPhases,
  validTimeline,
  verifiedReport,
} from './evidence.js'
import { operationPlan } from './operation.js'
import { digest } from './manifest.js'
import { randomUUID } from 'node:crypto'
import { diagnose, Blocked, Inconclusive } from './runner.js'
import { prepare } from './repair.js'
import { local, IntakeError } from './scan/acquire.js'

function options([directory, flag, image, ...args]) {
  image = image?.replace(/^sha256:/, '')
  if (
    !directory ||
    /^(-|\/\/|\w+:)/.test(directory) ||
    flag !== '--image' ||
    !/^[a-f0-9]{64}$/.test(image)
  )
    return
  if (args.length === 1 && args[0] === '--plan') return { directory, image }
  const opts = { directory, image }
  while (args.length) {
    const key = args.shift(),
      value = args.shift()
    if (
      !['--trust', '--generate', '--approve'].includes(key) ||
      opts[key] ||
      !/^sha256:[a-f0-9]{64}$/.test(value)
    )
      return
    opts[key] = value
  }
  if (opts['--trust']) return opts
}

export function validateRun(run, input) {
  const expected =
    input.variant === 'generate'
      ? 'generated'
      : !input.files['package-lock.json']
        ? 'lock_missing'
        : input.failure
  return validPhases(run, expected, input.contract)
}

const validSuccess = new Ajv().compile(schema)
export function verifiedEvidence(report) {
  return verifiedReport(report, validSuccess, digest)
}

async function evaluate(opts, report, signal) {
  if (process.versions.node.split('.')[0] !== '24')
    throw new Blocked('node_24_required')
  const { directory, image } = opts
  const { baseline, candidate, generation, diff } = prepare(directory, report)
  function check() {
    if (local(directory, true).source.digest !== baseline.sourceDigest)
      throw new Blocked('snapshot_changed')
  }
  async function attempt(input, key) {
    const state = {}
    let released = false
    const approval = opts[key]
    const run = {
      id: randomUUID(),
      variant: input.variant,
      started: new Date().toISOString(),
      approval,
    }
    try {
      await diagnose(
        image,
        signal,
        state,
        approval,
        approval ? '--approve' : '--plan',
        {
          input,
          environment: report.environmentDigest,
          check() {
            check()
            released = true
          },
        },
      )
    } catch (error) {
      if (error.message === 'environment_drift')
        report.drift = {
          expected: report.environmentDigest,
          observed: state.environmentDigest,
        }
      if (error.message === 'approval_required' && input.variant === 'generate')
        throw new Blocked('generation_unapproved')
      throw error
    } finally {
      const { executionDigest, environmentDigest, cleanup } = state
      report.environmentDigest ??= environmentDigest
      if (state.profile)
        report.worker ??= {
          host: state.host,
          imageId: image,
          limits: state.profile.limits,
          flags: state.profile.flags,
          builds: state.profile.builds,
          policy: state.profile.policySpec.id,
        }
      if (state.image) report.image = state.image
      if (!report.plans[input.variant])
        report.plans[input.variant] = {
          executionDigest,
          environmentDigest,
          ...operationPlan(input, state.argvDigest, digest),
        }
      if (cleanup) report.cleanup = cleanup
      if (released || state.runs?.length) {
        const raw = state.runs?.[0] ?? {}
        const reserved = [
          'launch',
          'probe',
          'cleanup',
          'executionDigest',
          'environmentDigest',
          'finished',
          '__proto__',
        ]
        const invalid = Object.keys(raw).some(
          (k) => Object.hasOwn(run, k) || reserved.includes(k),
        )
        Object.assign(run, invalid ? { error: 'inconsistent_evidence' } : raw, {
          executionDigest,
          environmentDigest,
          cleanup,
          finished: new Date().toISOString(),
        })
        run.launch =
          run.signal ??
          run.startExit ??
          (run.launchAttempted ? 'attempted' : 'skipped')
        run.install ??= 'skipped'
        run.probe = run.probeAttempted
          ? (run.outcome ?? 'attempted')
          : 'skipped'
        report.runs.push(run)
      }
    }
    check()
    if (signal.aborted) throw new Blocked('cancelled')
    if (
      !validTimeline(report.runs) ||
      run?.cleanup !== 'confirmed' ||
      run.approval !== run.executionDigest ||
      run.observedDigest !== report.environmentDigest ||
      !validateRun(run, input)
    )
      throw new Inconclusive('inconsistent_evidence')
    return run.outcome
  }
  function propose() {
    report.candidate = {
      diff,
      patchDigest: candidate.patchDigest,
      corrects: generation ? 'lock_missing' : 'script_missing',
    }
  }
  if (candidate && !generation) propose()
  if ((!generation && opts['--generate']) || (!candidate && opts['--approve']))
    throw new Blocked('approval_invalid')
  const original = await attempt(baseline, '--trust')
  report.comparison = { baseline: original, repeats: [] }
  if (original === 'undeclared_dependency')
    return ['failed', 'manual_review_required', 1]
  if (
    candidate &&
    original !== report.candidate?.corrects &&
    !(generation && original === 'lock_missing')
  )
    throw new Inconclusive('failure_unreproduced')
  if (!candidate && original !== 'ready') return ['failed', original, 1]
  if (generation) {
    await attempt(generation, '--generate')
    propose()
  }
  const outcomes = report.comparison.repeats
  if (!candidate) outcomes.push(original)
  while (outcomes.length < 2)
    outcomes.push(
      await attempt(candidate ?? baseline, candidate ? '--approve' : '--trust'),
    )
  if (outcomes[0] !== outcomes[1]) throw new Inconclusive('mixed_attempts')
  const [first, second] = report.runs.slice(-2)
  if (
    first.id === second.id ||
    first.executionDigest !== second.executionDigest ||
    first.variant !== second.variant
  )
    throw new Inconclusive('inconsistent_evidence')
  if (outcomes[0] !== 'ready') return ['failed', outcomes[0], 1]
  return ['verified', candidate ? 'repair_verified' : 'unchanged_verified', 0]
}
export async function verify(args) {
  const opts = options(args)
  const report = {
    schemaVersion: 1,
    mode: 'verify',
    approvalFormat: 'verify-m3-v2',
    candidate: null,
    plans: {},
    runs: [],
  }
  const controller = new AbortController()
  for (const sig of ['SIGINT', 'SIGTERM'])
    process.once(sig, () => controller.abort())
  let result
  try {
    result = opts
      ? await evaluate(opts, report, controller.signal)
      : ['error', 'invalid_arguments', 3]
  } catch (error) {
    if (error instanceof Inconclusive)
      result = ['inconclusive', error.message, 2]
    else if (error instanceof Blocked || error instanceof IntakeError)
      result = ['blocked', error.message, 2]
    else if (error.code || error instanceof SyntaxError)
      result = ['blocked', 'input_or_runner_unavailable', 2]
    else result = ['error', 'internal_error', 3]
  }
  const [verdict, reason, exitCode] = result
  const output = { ...report, verdict, reason, exitCode }
  if (
    (exitCode === 0 && !verifiedEvidence(output)) ||
    (exitCode === 1 && !failedReport(output, digest))
  ) {
    Object.assign(output, {
      verdict: 'inconclusive',
      reason: 'inconsistent_evidence',
      exitCode: 2,
    })
  }
  console.log(JSON.stringify(output))
  return output.exitCode
}
