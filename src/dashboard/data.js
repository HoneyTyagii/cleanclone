import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { canonical } from '../canonical.js'
import { doctorReport, verifiedReport } from '../evidence.js'
import { flags, expectedObservation } from '../controls.js'
import { policy } from '../closed.js'

function digest(value) {
  return (
    'sha256:' + bytesToHex(sha256(new TextEncoder().encode(canonical(value))))
  )
}
// Shared between the CLI and the sandboxed offline viewer.
export const maxBytes = 2 * 1024 * 1024
function check(value) {
  if (!value) throw Error('Invalid report')
}
function clean(value) {
  check(
    value === null ||
      typeof value === 'boolean' ||
      typeof value === 'string' ||
      Number.isFinite(value),
  )
  if (typeof value !== 'string') return value
  check(value.length <= 8192)
  const controls =
    /[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g
  // Test both interpretations so controls cannot hide a prefix or its separator.
  const separated = value.replace(controls, ' ')
  value = value.replace(controls, '')
  const sensitive =
    /-----BEGIN|gh[pousr]_|github_pat_|AKIA[A-Z0-9]{16}|sk-[\w-]{12}|bearer\s|(?:secret|password|token|api[_-]?key|authorization)\s*["']?\s*[:=]|:\/\/|(?:^|[\s(\[{"'=:,])(?:[A-Za-z]:[\\/]|\\\\|\/(?!health$))|\b[A-Z][A-Z_0-9]*=[^\s]/i
  if (sensitive.test(value) || sensitive.test(separated)) return '[redacted]'
  return value
}
function pick(obj, fields) {
  const result = {}
  for (const key of fields.split(' ')) {
    const v = obj?.[key]
    if (v === undefined) continue
    check(v === null || ['boolean', 'string', 'number'].includes(typeof v))
    result[key] = clean(v)
  }
  return result
}
function projectRun(run) {
  const out = pick(
    run,
    'id variant started finished node npm approval executionDigest observedDigest environmentDigest isolated loopbackOnly egressDenied restricted mounts intact emptyTree listener install launch probe launchAttempted probeAttempted probeElapsed startExit signal outcome cleanup error',
  )
  for (const [key, fields] of Object.entries({
    limits: 'cpu memory pids swap',
    output: 'stdout stderr',
    storage: 'work temp',
  }))
    if (run[key]) out[key] = pick(run[key], fields)
  if (run.samples)
    out.samples = run.samples.map((n) => {
      check(Number.isInteger(n))
      return n
    })
  if (run.responses)
    check(
      run.responses.length <= 100 &&
        run.responses.every(
          (s) =>
            Number.isInteger(s.status) &&
            s.status >= 200 &&
            s.status <= 599 &&
            typeof s.attributed === 'boolean' &&
            Number.isInteger(s.elapsed) &&
            (!s.body || typeof s.body.ok === 'boolean'),
        ),
    )
  if (run.responses)
    out.responses = run.responses.map((r) => ({
      ...pick(r, 'status reason elapsed attributed'),
      ...(r.body ? { body: pick(r.body, 'ok') } : {}),
    }))
  return out
}
// Restore only the reviewed public constants for a previously filtered control.
// The original environment digest must still match the reconstructed profile.
function doctorInput(data) {
  if (data.profile?.format !== 'closed-m1-summary') return data
  const { format, ...rest } = data.profile
  return {
    ...data,
    profile: {
      ...rest,
      policySpec: policy,
      flags: [...flags, '--hostname=cc-control'],
      expectedObservation,
      limits: expectedObservation.limits,
    },
  }
}
function filteredControl(raw) {
  const host = pick(
    raw,
    'rootless cgroup podman runtime runtimeVersion kernel os arch selinux',
  )
  host.controllers = raw.controllers.map(clean)
  host.security = {
    ...pick(raw.security, 'seccomp selinux label noNewPrivileges'),
    capabilities: raw.security.capabilities.map(clean),
  }
  const builds = {}
  for (const [name, hash] of Object.entries(raw.builds)) {
    check(
      /^[a-z]+(?:\.schema)?\.(?:js|json)$/.test(name) &&
        /^sha256:[a-f0-9]{64}$/.test(hash),
    )
    builds[name] = hash
  }
  return {
    ...host,
    ...pick(raw, 'image manifest runner probe policy rules'),
    builds,
    format: 'closed-m1-summary',
  }
}
function patchLine(line) {
  let content = line.endsWith('\r') ? line.slice(0, -1) : line
  if (content === '--- /dev/null') return
  if (/^(---|\+\+\+) /.test(content)) {
    content = content.slice(4).replace(/^[ab]\//, '')
  } else if (/^[+ -]/.test(content)) {
    content = content.slice(1)
  }
  check(clean(content) === content)
}
export function parseReport(text, validators) {
  check(
    typeof text === 'string' &&
      new TextEncoder().encode(text).length <= maxBytes,
  )
  const data = JSON.parse(text)
  const {
    mode,
    verdict,
    exitCode,
    runs = [],
    findings = [],
    source,
    contract,
    candidate,
  } = data
  check(data.schemaVersion === 1 && ['scan', 'verify', 'doctor'].includes(mode))
  check(
    Array.isArray(runs) &&
      runs.length <= 4 &&
      Array.isArray(findings) &&
      findings.length <= 5000,
  )
  check(/^[a-z0-9_]+$/.test(data.reason) && typeof data.reason === 'string')
  if (mode === 'scan' && exitCode === 3) {
    check(
      verdict === 'error' &&
        ['invalid_arguments', 'report_failed'].includes(data.reason) &&
        Object.keys(data).length === 5,
    )
    return pick(data, 'schemaVersion mode exitCode verdict reason')
  }
  if (mode === 'doctor')
    check(
      doctorReport(
        doctorInput(data),
        data.executionDigest,
        validators.doctor,
        digest,
      ),
    )
  if (mode === 'verify') {
    check(
      ['verified', 'failed', 'blocked inconclusive', 'error'][exitCode]
        ?.split(' ')
        .includes(verdict) && Number.isInteger(exitCode),
    )
    if (exitCode === 0) check(verifiedReport(data, validators.verify, digest))
    else check(!['repair_verified', 'unchanged_verified'].includes(data.reason))
    if (source)
      check(
        typeof source.digest === 'string' &&
          /^sha256:[a-f0-9]{64}$/.test(source.digest),
      )
    check(validators.findings(findings))
    check(
      data.plans && typeof data.plans === 'object' && Array.isArray(data.runs),
    )
    if (exitCode === 1) {
      const expected =
        data.reason === 'manual_review_required'
          ? 'undeclared_dependency'
          : data.reason
      check(
        [
          'status_mismatch',
          'body_mismatch',
          'undeclared_dependency',
          'service_exited',
          'readiness_timeout',
        ].includes(expected),
      )
      check(runs.length && runs.at(-1).outcome === expected)
      if (candidate)
        check(
          runs.slice(-2).length === 2 &&
            runs
              .slice(-2)
              .every(
                (a) => a.variant === 'candidate' && a.outcome === expected,
              ),
        )
    }
  } else check(validators[mode](data))
  const r = pick(
    data,
    'schemaVersion version approvalFormat mode reason verdict exitCode cleanup coverage highestSeverity environmentDigest executionDigest observedDigest image',
  )
  r.findings = findings.map((f) =>
    pick(
      f,
      'code path line endLine evidence inference action confidence severity phase',
    ),
  )
  if (mode === 'verify' && data.drift) {
    const { expected, observed } = data.drift
    check(
      data.reason === 'environment_drift' &&
        expected === data.environmentDigest &&
        observed !== expected &&
        [expected, observed].every(
          (v) => typeof v === 'string' && /^sha256:[a-f0-9]{64}$/.test(v),
        ),
    )
    r.drift = { expected, observed }
  }
  r.runs = runs.map(projectRun)
  if (source)
    check(source.paths.length <= 20000 && source.omissions.length <= 20000)
  if (source)
    r.source = {
      ...pick(source, 'kind sha digest directory repository'),
      paths: source.paths.map((p) => clean(String(p))),
      omissions: source.omissions.map((p) => clean(String(p))),
    }
  if (data.target) r.target = pick(data.target, 'node npm os arch')
  if (contract) {
    r.contract = pick(
      contract,
      'directory port path status line launch defaultPort entry',
    )
    if (contract.commands)
      r.contract.commands = contract.commands.map((c) =>
        pick(c, 'name phase line'),
      )
    if (contract.requirements)
      r.contract.requirements = contract.requirements.map((req) =>
        pick(req, 'tool path line range result'),
      )
    if (contract.environment)
      r.contract.environment = contract.environment
        .filter(
          (name) =>
            typeof name === 'string' && /^[A-Za-z_][A-Za-z_0-9]*$/.test(name),
        )
        .map(clean)
    if (contract.expected) {
      if (mode === 'scan') {
        // Match the scanner's public field syntax. Never silently rename a
        // sensitive key or project it into a misleading partial expectation.
        const fields = Object.entries(contract.expected)
        for (const [name, value] of fields)
          check(
            /^\w{1,50}$/.test(name) &&
              clean(name) === name &&
              typeof value === 'boolean',
          )
        r.contract.expected = Object.fromEntries(fields)
      } else r.contract.expected = pick(contract.expected, 'ok')
    }
  }
  r.candidate = null
  if (candidate) {
    check(
      mode === 'verify' &&
        typeof candidate.diff === 'string' &&
        candidate.diff.length <= 16384,
    )
    r.candidate = pick(candidate, 'patchDigest corrects')
    check(!/\r(?!\n)/.test(candidate.diff))
    candidate.diff.split('\n').forEach(patchLine)
    r.candidate.diff = candidate.diff
  }
  if (mode === 'doctor') {
    delete r.findings
    delete r.candidate
    if (verdict === 'feasible')
      r.profile = filteredControl(doctorInput(data).profile)
    if (data.host) r.host = pick(data.host, 'rootless')
  }
  if (mode === 'verify') {
    if (data.worker)
      r.worker = {
        host: {
          ...pick(data.worker.host, 'rootless'),
          security: pick(data.worker.host?.security, 'selinux'),
        },
      }
    r.plans = {}
    for (const key of ['baseline', 'generate', 'candidate']) {
      const plan = data.plans?.[key]
      if (plan)
        r.plans[key] = {
          ...pick(
            plan,
            'argvDigest workspaceDigest executionDigest environmentDigest expectedLockDigest',
          ),
          contract: pick(
            plan.contract,
            'path port status body host samples minSpan timeout',
          ),
          install: plan.install.map(commandPart),
          start: plan.start?.map(commandPart) ?? null,
        }
    }
    if (data.comparison)
      r.comparison = {
        baseline: clean(data.comparison.baseline),
        repeats: data.comparison.repeats.map(clean),
      }
    if (exitCode === 0) check(verifiedReport(r, validators.verify, digest))
  }
  if (mode === 'doctor')
    check(
      doctorReport(
        doctorInput(r),
        r.executionDigest,
        validators.doctor,
        digest,
      ),
    )
  if (mode !== 'verify') check(validators[mode](r))
  return r
}
// A digest can detect a changed patch. It cannot establish who supplied a report.
export async function checkPatch(r) {
  if (!r.candidate) return
  check(digest(r.candidate.diff) === r.candidate.patchDigest)
}
function commandPart(v) {
  check(typeof v === 'string')
  return v === '/opt/npm/bin/npm-cli.js' ? 'npm' : clean(v)
}
