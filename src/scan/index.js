import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, dirname, basename, sep, join } from 'node:path'
import { Worker } from 'node:worker_threads'
import Ajv from 'ajv'
import semver from 'semver'
import { publicText } from '../privacy.js'
import { github } from './acquire.js'
import schema from './schema.json' with { type: 'json' }

const valid = new Ajv().compile(schema)
function options([input, ...args]) {
  if (!input || input.startsWith('-')) return
  const remote = github.exec(input)
  if (
    remote
      ? /^\.+(?:git)?$/.test(remote[2])
      : /^(?:[\w+.-]+:|\/\/|git@)/.test(input)
  )
    return
  const opts = new Map()
  while (args.length) {
    const key = args.shift()
    if (
      !['--target-node', '--target-npm', '--out', '--ref', '--json'].includes(
        key,
      ) ||
      opts.has(key)
    )
      return
    const value = key === '--json' ? true : args.shift()
    if (!value || (value !== true && value.startsWith('-'))) return
    opts.set(key, value)
  }
  const ref = opts.get('--ref')
  if (
    ref &&
    (!remote ||
      !/^[\w./-]{1,200}$/.test(ref) ||
      ref.split('/').some((p) => !p || p === '.' || p === '..'))
  )
    return
  const target = {
    node: opts.get('--target-node') ?? '24',
    npm: opts.get('--target-npm') ?? '11',
    os: process.platform,
    arch: process.arch,
  }
  for (const key of ['node', 'npm']) {
    if (target[key] === 'unknown') target[key] = null
    else if (
      !/^\d+(?:\.\d+){0,2}$/.test(target[key]) ||
      !semver.validRange(target[key])
    )
      return
  }
  return {
    input,
    github: Boolean(remote),
    target,
    ref,
    json: opts.has('--json'),
    out: opts.get('--out'),
  }
}

function run(opts) {
  return new Promise((resolve) => {
    const worker = new Worker(new URL('./worker.js', import.meta.url), {
      workerData: opts,
      resourceLimits: { maxOldGenerationSizeMb: 256, stackSizeMb: 4 },
    })
    let provenance
    const timer = setTimeout(() => finish({ error: 'scan_timeout' }), 30000)
    function finish(result) {
      clearTimeout(timer)
      resolve({ ...result, source: result.source ?? provenance })
      worker.terminate()
    }
    worker.on('message', (msg) => {
      if (msg.provenance) provenance = msg.provenance
      else finish(msg)
    })
    worker.once('error', () => finish({ error: 'worker_failed' }))
    worker.once('exit', () => {
      clearTimeout(timer)
      resolve({ source: provenance, error: 'worker_failed' })
    })
  })
}

const actions = {
  snapshot_limit:
    'Select a smaller standalone project within the file, entry and byte limits.',
  unsafe_snapshot:
    'Check for links, special files, duplicate paths or conflicting archive entries.',
  snapshot_changed: 'Stop concurrent edits and scan a stable copy.',
  archive_incomplete: 'Retry the pinned revision with a complete archive.',
  github_access_or_rate_limit:
    'Check public access and retry after the API rate limit resets.',
  github_download_failed:
    'Check the canonical public repository URL and retry the pinned revision.',
  scan_timeout: 'Reduce the input size and retry within the 30-second limit.',
  invalid_encoding: 'Save source and metadata files as valid UTF-8.',
}
export function summarize(result, opts) {
  const {
    error,
    contract = {},
    findings = [],
    source = {
      kind: opts.github ? 'github' : 'local',
      directory: '.',
      paths: [],
      omissions: [],
      sha: null,
      digest: null,
    },
  } = result
  if (error)
    findings.push({
      code: error,
      ...(result.networkFailure === 'dns' && { networkFailure: 'dns' }),
      phase: result.source?.digest ? 'analysis' : 'acquisition',
      severity: 'warning',
      confidence: 'uncertain',
      path: '.',
      line: null,
      endLine: null,
      evidence: 'Snapshot or analysis incomplete',
      inference: 'Coverage cannot be established',
      action:
        result.networkFailure === 'dns'
          ? 'Check DNS resolution for GitHub and retry the pinned revision.'
          : (actions[error] ??
            'Check access, input limits and supported file types.'),
    })
  const incomplete = findings.some((f) => f.confidence === 'uncertain')
  const blocked = findings.some((f) => f.severity === 'blocker')
  const report = {
    schemaVersion: 1,
    mode: 'scan',
    // Redact at the publication boundary, after resolution and snapshot hashing.
    source: {
      ...source,
      paths: source.paths.map(publicText),
      ...(source.repository && { repository: publicText(source.repository) }),
    },
    target: opts.target,
    contract: {
      ...contract,
      ...(contract.entry && { entry: publicText(contract.entry) }),
      ...(contract.requirements && {
        requirements: contract.requirements.map((r) => ({
          ...r,
          path: publicText(r.path),
        })),
      }),
    },
    findings: findings.map((f) => ({
      ...f,
      path: publicText(f.path),
      evidence: publicText(f.evidence),
    })),
    candidate: null,
    runs: [],
    coverage: incomplete ? 'incomplete' : 'complete',
    highestSeverity: blocked ? 'blocker' : findings.length ? 'warning' : 'none',
    verdict: incomplete ? 'incomplete' : blocked ? 'findings' : 'complete',
    reason:
      error ??
      (incomplete
        ? 'review_required'
        : blocked
          ? 'blockers_found'
          : 'scan_complete'),
    exitCode: incomplete ? 2 : blocked ? 1 : 0,
  }
  if (!valid(report)) throw Error('Inconsistent scan evidence')
  return report
}

function publish(opts, body) {
  const parent = fs.realpathSync(
    opts.out ? dirname(resolve(opts.out)) : tmpdir(),
  )
  const path = opts.out ? join(parent, basename(resolve(opts.out))) : parent
  if (!opts.github) {
    let input = resolve(opts.input)
    try {
      input = fs.realpathSync(input)
    } catch (err) {
      if (err.code !== 'ENOENT') throw err
    }
    if (input === '/' || path === input || path.startsWith(input + sep))
      throw Error()
  }
  if (opts.out) fs.mkdirSync(path, { mode: 0o700 })
  const dir = opts.out ? path : fs.mkdtempSync(join(parent, 'cleanclone-'))
  const temp = join(dir, '.report.tmp')
  fs.writeFileSync(temp, body, { mode: 0o600, flag: 'wx', flush: true })
  fs.renameSync(temp, join(dir, 'report.json'))
  return join(dir, 'report.json')
}

export async function scan(args) {
  const opts = options(args)
  if (!opts) {
    console.log(
      JSON.stringify({
        schemaVersion: 1,
        mode: 'scan',
        verdict: 'error',
        reason: 'invalid_arguments',
        exitCode: 3,
      }),
    )
    return 3
  }
  try {
    const report = summarize(await run(opts), opts)
    const text = JSON.stringify(report)
    const path = publish(opts, text + '\n')
    if (opts.json) console.log(text)
    else {
      console.log(
        'scan | ' +
          report.coverage +
          ' | ' +
          report.reason +
          ' | ' +
          report.source.paths.length +
          ' files',
      )
      if (report.source.sha) console.log('Commit ' + report.source.sha)
      if (report.source.digest) console.log(report.source.digest)
      for (const f of report.findings)
        console.log(
          f.severity +
            ' [' +
            f.confidence +
            '] ' +
            f.code +
            ' ' +
            f.path +
            (f.line ? ':' + f.line : '') +
            ' — ' +
            f.evidence +
            '. ' +
            f.action,
        )
    }
    console.error('Report ' + JSON.stringify(path))
    return report.exitCode
  } catch {
    console.log(
      JSON.stringify({
        schemaVersion: 1,
        mode: 'scan',
        verdict: 'error',
        reason: 'report_failed',
        exitCode: 3,
      }),
    )
    return 3
  }
}
