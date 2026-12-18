import Ajv from 'ajv'
import schema from './verify.schema.json' with { type: 'json' }
import { expectedObservation } from './profile.js'
import { policy } from './closed.js'
import { isDeepStrictEqual } from 'node:util'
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

function validPhases(run, expected, contract) {
  if (
    !run ||
    run.intact !== true ||
    run.emptyTree !== true ||
    run.isolated !== true ||
    Object.hasOwn(run, 'error') ||
    !['stdout', 'stderr'].every(
      (k) =>
        Number.isSafeInteger(run.output?.[k]) &&
        run.output[k] >= 0 &&
        run.output[k] <= 262144,
    )
  )
    return false
  const skipped =
    ['listener', 'responses', 'samples', 'signal', 'probeAttempted'].every(
      (k) => !Object.hasOwn(run, k),
    ) &&
    (run.probe === undefined || run.probe === 'skipped')
  if (expected === 'generated' || expected === 'lock_missing') {
    const generation = expected === 'generated'
    return (
      skipped &&
      !Object.hasOwn(run, 'startExit') &&
      !Object.hasOwn(run, 'launchAttempted') &&
      (run.launch === undefined || run.launch === 'skipped') &&
      run.install === (generation ? 0 : 1) &&
      run.outcome === (generation ? 'generated' : 'lock_missing')
    )
  }
  if (run.install !== 0) return false
  if (expected && expected !== 'ready')
    return (
      skipped &&
      run.launchAttempted === true &&
      run.startExit === 1 &&
      (run.launch === undefined || run.launch === 1) &&
      run.outcome === expected
    )
  if (
    run.listener !== true ||
    (run.launch !== undefined && run.launchAttempted !== true) ||
    (run.probe !== undefined && run.probeAttempted !== true) ||
    (run.launch !== undefined &&
      run.launch !== (run.signal ?? run.startExit)) ||
    (run.probe !== undefined && run.probe !== run.outcome) ||
    !Array.isArray(run.samples) ||
    !(
      (run.signal === 'SIGTERM' && run.startExit === null) ||
      (run.signal === null && run.startExit === 143)
    ) ||
    !Array.isArray(run.responses) ||
    !run.responses.length
  )
    return false
  const { samples, responses } = run
  if (
    !responses.every(
      (r, i) =>
        r?.attributed === true &&
        Number.isInteger(r.status) &&
        r.status >= 200 &&
        r.status <= 599 &&
        (r.body === undefined ||
          isDeepStrictEqual(r.body, { ok: true }) ||
          isDeepStrictEqual(r.body, { ok: false })) &&
        Number.isInteger(r.elapsed) &&
        r.elapsed >= 0 &&
        r.elapsed < 15000 &&
        (!i || r.elapsed > responses[i - 1].elapsed) &&
        r.reason ===
          (r.status !== contract.status
            ? 'status_mismatch'
            : JSON.stringify(r.body) !== contract.body
              ? 'body_mismatch'
              : null),
    )
  )
    return false
  if (run.outcome === 'ready')
    return (
      samples?.length === 3 &&
      samples[2] - samples[0] >= 1000 &&
      responses.length >= 3 &&
      responses.slice(-3).every((r, i) => !r.reason && samples[i] === r.elapsed)
    )
  return (
    ['status_mismatch', 'body_mismatch'].includes(run.outcome) &&
    samples.length === 0 &&
    responses.length >= 3 &&
    responses.every((r) => r.reason === run.outcome) &&
    responses.at(-1).elapsed >= 14000
  )
}

const validSuccess = new Ajv().compile(schema)

// Schema checks field types. Cross-check the entire sequence against its grants.
export function verifiedEvidence(report) {
  if (!validSuccess(report)) return false
  const { candidate, plans, runs, environmentDigest, comparison } = report
  const { port, path, status, body } = policy.contract
  if (
    report.contract.port !== port ||
    report.contract.path !== path ||
    report.contract.status !== status ||
    !isDeepStrictEqual(report.contract.expected, JSON.parse(body)) ||
    report.contract.directory !== '.' ||
    report.worker.host?.rootless !== true ||
    report.worker.host.security?.selinux !== 'enforcing' ||
    report.findings.some((f) => f?.confidence !== 'confirmed') ||
    (candidate
      ? report.findings.length !== 1 ||
        report.findings[0].code !== candidate.corrects
      : report.findings.length !== 0)
  )
    return false
  const expected = candidate
    ? [
        candidate.corrects,
        ...(candidate.corrects === 'lock_missing' ? ['generated'] : []),
        'ready',
        'ready',
      ]
    : ['ready', 'ready']
  if (
    report.reason !== (candidate ? 'repair_verified' : 'unchanged_verified') ||
    (candidate && candidate.patchDigest !== digest(candidate.diff)) ||
    comparison.baseline !== expected[0] ||
    runs.length !== expected.length ||
    new Set(runs.map((r) => r.id)).size !== runs.length
  )
    return false
  return runs.every((run, i) => {
    const variant =
      !candidate || i === 0
        ? 'baseline'
        : expected[i] === 'generated'
          ? 'generate'
          : 'candidate'
    const plan = plans[variant]
    return (
      run.variant === variant &&
      run.outcome === expected[i] &&
      plan?.environmentDigest === environmentDigest &&
      run.environmentDigest === environmentDigest &&
      run.observedDigest === environmentDigest &&
      run.executionDigest === plan.executionDigest &&
      run.approval === run.executionDigest &&
      run.node === expectedObservation.node &&
      run.npm === expectedObservation.npm &&
      isDeepStrictEqual(run.limits, expectedObservation.limits) &&
      isDeepStrictEqual(plan.contract, policy.contract) &&
      validPhases(run, expected[i], plan.contract)
    )
  })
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
          ...(input.lock ? { expectedLockDigest: digest(input.lock) } : {}),
          install: input.install,
          start: input.start,
          contract: input.contract,
          workspaceDigest: digest(input.files),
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
  if (exitCode === 0 && !verifiedEvidence(output)) {
    Object.assign(output, {
      verdict: 'inconclusive',
      reason: 'inconsistent_evidence',
      exitCode: 2,
    })
  }
  console.log(JSON.stringify(output))
  return output.exitCode
}
