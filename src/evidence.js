import { operationDigest } from './operation.js'
import { policy } from './closed.js'
import { expectedObservation } from './controls.js'
import { canonical } from './canonical.js'

// Exact JSON comparisons also reject unexpected response properties.
function equal(a, b) {
  if (a === undefined || b === undefined) return false
  return canonical(a) === canonical(b)
}

// Attempt boundaries are UTC wall-clock milliseconds. Probe readings are
// floored monotonic offsets inside that interval. Allow one tick of rounding.
export function validTimeline(runs) {
  let previous = 0
  for (const run of runs) {
    const start = Date.parse(run?.started)
    const finish = Date.parse(run?.finished)
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(finish) ||
      new Date(start).toISOString() !== run.started ||
      new Date(finish).toISOString() !== run.finished ||
      start < previous ||
      finish <= start
    )
      return false
    const duration = finish - start
    const fits = (ms) =>
      Number.isSafeInteger(ms) && ms >= 0 && ms <= duration + 1
    if (
      Object.hasOwn(run, 'responses') &&
      (!Array.isArray(run.responses) ||
        !run.responses.every((r) => fits(r?.elapsed)))
    )
      return false
    if (
      Object.hasOwn(run, 'samples') &&
      (!Array.isArray(run.samples) || !run.samples.every(fits))
    )
      return false
    if (
      Object.hasOwn(run, 'probeElapsed') &&
      (!fits(run.probeElapsed) ||
        !['readiness_timeout', 'status_mismatch', 'body_mismatch'].includes(
          run.outcome,
        ) ||
        run.probeElapsed < policy.contract.timeout ||
        !(run.probeElapsed >= run.responses?.at(-1)?.elapsed))
    )
      return false
    previous = finish
  }
  return true
}

export function validPhases(run, expected, contract) {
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
  // Failure evidence is never admissible for a required ready phase.
  const exited = !expected && run.outcome === 'service_exited'
  if (
    run.listener !== true ||
    (run.launch !== undefined && run.launchAttempted !== true) ||
    (run.probe !== undefined && run.probeAttempted !== true) ||
    (run.launch !== undefined &&
      run.launch !== (run.signal ?? run.startExit)) ||
    (run.probe !== undefined && run.probe !== run.outcome) ||
    !Array.isArray(run.samples) ||
    !(exited
      ? (run.signal === null && [1, 137].includes(run.startExit)) ||
        (run.signal === 'SIGKILL' && run.startExit === null)
      : (run.signal === 'SIGTERM' && run.startExit === null) ||
        (run.signal === null && run.startExit === 143)) ||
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
          equal(r.body, { ok: true }) ||
          equal(r.body, { ok: false })) &&
        Number.isInteger(r.elapsed) &&
        r.elapsed >= 0 &&
        r.elapsed < 15000 &&
        (!i || r.elapsed - responses[i - 1].elapsed >= 500) &&
        r.reason ===
          (r.status !== contract.status
            ? 'status_mismatch'
            : JSON.stringify(r.body) !== contract.body
              ? 'body_mismatch'
              : null),
    )
  )
    return false
  if (exited || (!expected && run.outcome === 'readiness_timeout'))
    return (
      run.launchAttempted === true &&
      run.probeAttempted === true &&
      samples.length === responses.length &&
      samples.length < 3 &&
      responses.every((r, i) => !r.reason && r.elapsed === samples[i]) &&
      (exited ||
        samples.at(-1) >= 14500 ||
        (Number.isSafeInteger(run.probeElapsed) &&
          run.probeElapsed >= contract.timeout))
    )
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

// The only M3 script repair replaces one adjacent launch line. Context includes
// the closing fence and may carry CRLF bytes and an explicit EOF marker.
function scriptRepair(diff, install, launch) {
  const lines = diff.split('\n')
  const first = install.line
  const cr = lines[3]?.endsWith('\r') ? '\r' : ''
  const eof = lines[7] === '\\ No newline at end of file'
  return (
    lines[0] === '--- a/README.md' &&
    lines[1] === '+++ b/README.md' &&
    lines[2] === '@@ -' + first + ',3 +' + first + ',3 @@' &&
    lines[3] === ' npm ci' + cr &&
    lines[4] === '-npm run ' + launch.name + cr &&
    lines[5] === '+npm start' + cr &&
    /^ {1,4}(?:`{3,}|~{3,}) *\r?$/.test(lines[6]) &&
    lines[6].endsWith('\r') === (!eof && !!cr) &&
    lines.length === (eof ? 9 : 8) &&
    lines.at(-1) === ''
  )
}

function lockRepair(diff, expected, digest) {
  const lines = diff.split('\n')
  const contents = lines.slice(3, -1)
  if (
    lines[0] !== '--- /dev/null' ||
    lines[1] !== '+++ b/package-lock.json' ||
    lines[2] !== '@@ -0,0 +1,' + contents.length + ' @@' ||
    lines.at(-1) !== '' ||
    !contents.every((line) => line.startsWith('+'))
  )
    return false
  const bytes = contents.map((line) => line.slice(1)).join('\n') + '\n'
  if (digest(bytes) !== expected) return false
  try {
    const { name, version } = JSON.parse(bytes)
    if (
      typeof name !== 'string' ||
      typeof version !== 'string' ||
      !/^[a-z][a-z0-9-]{0,63}$/.test(name) ||
      !/^\d+\.\d+\.\d+$/.test(version)
    )
      return false
    const root = { name, version }
    return (
      bytes ===
      JSON.stringify(
        { ...root, lockfileVersion: 3, requires: true, packages: { '': root } },
        null,
        2,
      ) +
        '\n'
    )
  } catch {
    return false
  }
}

function npmCommand(command) {
  if (!Array.isArray(command) || command[0] !== 'npm') return command
  return [policy.install[0], ...command.slice(1)]
}

function consistentPlans(report, digest) {
  const {
    contract,
    candidate,
    plans,
    source,
    findings,
    approvalFormat,
    environmentDigest,
  } = report
  const stale = candidate?.corrects === 'script_missing'
  const lock = candidate?.corrects === 'lock_missing'
  const variants = [
    'baseline',
    ...(lock ? ['generate'] : []),
    ...(candidate ? ['candidate'] : []),
  ]
  if (
    contract.entry !== 'app.mjs' ||
    report.target?.node !== expectedObservation.node.slice(1) ||
    report.target?.npm !== expectedObservation.npm ||
    !equal(Object.keys(plans).sort(), variants.slice().sort()) ||
    new Set(variants.map((v) => plans[v].executionDigest)).size !==
      variants.length ||
    !Array.isArray(contract.commands) ||
    contract.commands.length !== 2 ||
    !equal(source.omissions, []) ||
    !Array.isArray(source.paths) ||
    !equal([...source.paths].sort(), [
      'README.md',
      'app.mjs',
      ...(lock ? [] : ['package-lock.json']),
      'package.json',
    ]) ||
    (approvalFormat !== undefined && approvalFormat !== 'verify-m3-v2')
  )
    return false
  const [install, launch] = contract.commands
  if (
    install?.name !== 'ci' ||
    install.phase !== 'install' ||
    !Number.isSafeInteger(install.line) ||
    install.line < 1 ||
    launch?.phase !== 'launch' ||
    launch.line !== install.line + 1 ||
    typeof launch.name !== 'string' ||
    !/^[a-z][a-z0-9-]{0,30}$/.test(launch.name) ||
    contract.launch !== (stale ? 'missing' : 'explicit') ||
    stale === (launch.name === 'start')
  )
    return false
  if (
    candidate &&
    plans.candidate.workspaceDigest === plans.baseline.workspaceDigest
  )
    return false
  if (
    stale &&
    (findings[0].line !== launch.line ||
      !scriptRepair(candidate.diff, install, launch))
  )
    return false
  if (
    lock &&
    (findings[0].path !== 'package-lock.json' ||
      plans.generate.workspaceDigest !== plans.baseline.workspaceDigest ||
      !lockRepair(candidate.diff, plans.generate.expectedLockDigest, digest))
  )
    return false
  for (const variant of variants) {
    const plan = plans[variant]
    const generation = variant === 'generate'
    const missing = variant === 'baseline' && stale
    const expectedInstall = generation
      ? [
          policy.install[0],
          'install',
          '--package-lock-only',
          '--ignore-scripts',
          '--offline',
          '--no-audit',
          '--no-fund',
        ]
      : policy.install
    const expectedStart = generation
      ? null
      : missing
        ? [policy.start[0], 'run', launch.name, '--offline']
        : policy.start
    if (
      !equal(npmCommand(plan.install), expectedInstall) ||
      !equal(npmCommand(plan.start), expectedStart) ||
      Object.hasOwn(plan, 'expectedLockDigest') !== generation
    )
      return false
    if (approvalFormat === undefined) {
      // Historical v1 reports carried only opaque execution hashes.
      if (Object.hasOwn(plan, 'argvDigest')) return false
      continue
    }
    if (
      typeof plan.argvDigest !== 'string' ||
      !/^sha256:[a-f0-9]{64}$/.test(plan.argvDigest) ||
      plan.argvDigest !== plans.baseline.argvDigest ||
      operationDigest(
        environmentDigest,
        variant,
        source.digest,
        missing
          ? 'script_missing'
          : report.reason === 'manual_review_required'
            ? 'undeclared_dependency'
            : null,
        variant === 'candidate' ? candidate.patchDigest : undefined,
        { ...plan, install: expectedInstall, start: expectedStart },
        digest,
      ) !== plan.executionDigest
    )
      return false
  }
  return true
}

function consistentAttempt(report, run, variant, expected) {
  const { environmentDigest } = report
  const plan = report.plans[variant]
  return (
    run.variant === variant &&
    run.outcome === expected &&
    plan?.environmentDigest === environmentDigest &&
    run.environmentDigest === environmentDigest &&
    run.observedDigest === environmentDigest &&
    run.executionDigest === plan.executionDigest &&
    run.approval === run.executionDigest &&
    run.cleanup === 'confirmed' &&
    run.node === expectedObservation.node &&
    run.npm === expectedObservation.npm &&
    equal(run.limits, expectedObservation.limits) &&
    equal(
      [
        run.restricted,
        run.mounts,
        run.storage,
        run.loopbackOnly,
        run.egressDenied,
      ],
      expectedObservation.controls,
    ) &&
    equal(plan.contract, policy.contract) &&
    Object.hasOwn(run, 'launch') &&
    Object.hasOwn(run, 'probe') &&
    validPhases(
      run,
      [
        'generated',
        'lock_missing',
        'script_missing',
        'undeclared_dependency',
        'ready',
      ].includes(expected)
        ? expected
        : null,
      plan.contract,
    )
  )
}

// A conclusive failure must explain every completed phase just as a success
// does. Blocked and interrupted reports may instead carry partial evidence.
export function failedReport(report, digest) {
  const { runs, reason, candidate, comparison, contract } = report
  const manual = reason === 'manual_review_required'
  const failure = manual ? 'undeclared_dependency' : reason
  const hash = (value) =>
    typeof value === 'string' && /^sha256:[a-f0-9]{64}$/.test(value)
  if (
    ![
      'status_mismatch',
      'body_mismatch',
      'service_exited',
      'readiness_timeout',
      'undeclared_dependency',
    ].includes(failure) ||
    report.cleanup !== 'confirmed' ||
    Object.hasOwn(report, 'drift') ||
    Object.hasOwn(report, 'error') ||
    report.worker?.host?.rootless !== true ||
    report.worker.host.security?.selinux !== 'enforcing' ||
    report.source?.kind !== 'local' ||
    report.coverage !== 'complete' ||
    report.contract?.directory !== '.' ||
    !hash(report.environmentDigest) ||
    !hash(report.source?.digest) ||
    !Array.isArray(runs) ||
    !validTimeline(runs) ||
    new Set(runs.map((r) => r.id)).size !== runs.length ||
    !runs.every(
      (r) => typeof r.id === 'string' && r.id && hash(r.executionDigest),
    ) ||
    contract?.status !== policy.contract.status ||
    contract.port !== policy.contract.port ||
    contract.path !== policy.contract.path ||
    !equal(contract.expected, JSON.parse(policy.contract.body)) ||
    (candidate &&
      (failure === 'undeclared_dependency' ||
        !['script_missing', 'lock_missing'].includes(candidate.corrects) ||
        candidate.patchDigest !== digest(candidate.diff))) ||
    !consistentPlans(report, digest)
  )
    return false
  const expected = candidate
    ? [
        candidate.corrects,
        ...(candidate.corrects === 'lock_missing' ? ['generated'] : []),
        failure,
        failure,
      ]
    : [failure]
  return (
    runs.length === expected.length &&
    comparison?.baseline === expected[0] &&
    equal(comparison.repeats, candidate ? [failure, failure] : []) &&
    runs.every((run, i) =>
      consistentAttempt(
        report,
        run,
        i === 0
          ? 'baseline'
          : expected[i] === 'generated'
            ? 'generate'
            : 'candidate',
        expected[i],
      ),
    )
  )
}

// Schema checks field types. Cross-check the entire sequence against its grants.
export function verifiedReport(report, validSuccess, digest) {
  if (!validSuccess(report)) return false
  const { candidate, runs, comparison } = report
  const { port, path, status, body } = policy.contract
  if (
    report.contract.port !== port ||
    report.contract.path !== path ||
    report.contract.status !== status ||
    !equal(report.contract.expected, JSON.parse(body)) ||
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
  if (!validTimeline(runs) || !consistentPlans(report, digest)) return false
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
    return consistentAttempt(report, run, variant, expected[i])
  })
}

export function doctorReport(report, approval, validate, digest) {
  if (!validate(report)) return false
  if (report.verdict !== 'feasible') return true
  const { profile, environmentDigest } = report
  if (
    report.executionDigest !== approval ||
    digest(profile) !== environmentDigest ||
    report.observedDigest !== environmentDigest ||
    profile.manifest !== report.image ||
    !profile.policySpec ||
    digest(profile.policySpec) !== digest(policy) ||
    !Object.entries(report.host).every(
      ([key, value]) =>
        Object.hasOwn(profile, key) && digest(profile[key]) === digest(value),
    )
  )
    return false
  return report.runs.every((run) => {
    const [first, second, last] = run.samples
    return (
      run.observedDigest === environmentDigest &&
      first < second &&
      second < last &&
      last - first >= policy.contract.minSpan &&
      last < policy.contract.timeout
    )
  })
}
