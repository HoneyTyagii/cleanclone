import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { validators } from '../src/dashboard/render.js'
import { status } from './status.mjs'

const target = { node: '24', npm: '11', os: 'linux', arch: 'x64' }

function service(entry, install, start, environment = [], defaultPort) {
  return {
    commands: [
      { name: 'install', phase: 'install', line: install },
      { name: 'start', phase: 'launch', line: start },
    ],
    directory: '.',
    requirements: [],
    launch: 'explicit',
    entry,
    environment,
    ...(defaultPort && { defaultPort }),
  }
}

export const snapshots = [
  {
    repository: 'octocat/Hello-World',
    sha: '7fd1a60b01f91b314f59955a4e4d4e80d8edf11d',
    digest:
      'sha256:8a8e6f7c70fec7931941c5872de652d2a58bd43aa370129a220c7a8dff60c02e',
    paths: ['README'],
    incomplete: true,
    contract: { commands: [], directory: '.' },
    locations: [
      ['install', 'README', 1, 1],
      ['launch', 'README', 1, 1],
      ['metadata', 'package.json', null, null],
    ],
    warnings: ['steps_ambiguous', 'steps_ambiguous', 'unsupported_project'],
  },
  {
    repository: 'BigSkyCoder2003/challenge10_1CS493',
    sha: 'bb977b7fdbdcd7665380ad9e1ac77145555a370a',
    digest:
      'sha256:564242de8c7f213bce2ff8a60320a046ca21a5209fd9fca66f557b535ec29f3b',
    paths: [
      '.dockerignore',
      'Dockerfile',
      'README.md',
      'index.js',
      'package-lock.json',
      'package.json',
    ],
    contract: service('index.js', 8, 9, ['PORT'], 3000),
    warnings: [],
  },
  {
    repository: 'DialloAbdourahman/hello-world',
    sha: 'bf0f58caac51018e4af82d6b2e28ee3f2803d924',
    digest:
      'sha256:1922a4c6eb362abf924bc39eb61b90e1e567a162c7a61676e7cb439da83233c4',
    paths: [
      '.gitignore',
      'README.md',
      'index.js',
      'package-lock.json',
      'package.json',
    ],
    contract: service('index.js', 13, 19),
    warnings: [],
  },
  {
    repository: 'AhmedmmAli/node-hello-world',
    sha: 'a3d50d9f0bafbdce6cad1b5bb51ca25c4ccab2fc',
    digest:
      'sha256:dd7e14a12a9b10190dd3ba0635231f7f50912362242648df1232878e261a428f',
    paths: [
      '.gitignore',
      'README.md',
      'app.js',
      'manifest.yml',
      'package.json',
    ],
    contract: service('app.js', 8, 9),
    locations: [['install', 'package-lock.json', null, null]],
    warnings: ['lock_missing'],
  },
]

function scan({ repository, sha }) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'cc-smoke-'))
  try {
    const result = spawnSync(
      process.execPath,
      [
        'src/cli.js',
        'scan',
        'https://github.com/' + repository,
        '--ref',
        sha,
        '--out',
        join(dir, 'scan'),
        '--json',
      ],
      { timeout: 45000, killSignal: 'SIGKILL', encoding: 'utf8' },
    )
    if (result.error?.code === 'ETIMEDOUT') return { failure: 'scan timeout' }
    if (result.error || result.signal) return { failure: 'scan interrupted' }
    try {
      return { report: JSON.parse(result.stdout), code: result.status }
    } catch {
      return { failure: 'invalid evidence' }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

export function classify(expected, { report, code }) {
  if (
    !validators.scan(report) ||
    report.exitCode !== code ||
    report.runs?.length !== 0 ||
    report.candidate !== null
  )
    return 'invalid evidence'
  if (report.reason === 'acquisition_failed')
    return report.findings.some(
      (f) => f.code === report.reason && f.networkFailure === 'dns',
    )
      ? 'DNS failure'
      : 'acquisition failure'
  if (
    ['github_access_or_rate_limit', 'github_download_failed'].includes(
      report.reason,
    )
  )
    return 'GitHub access or download failure'
  if (report.reason === 'scan_timeout') return 'scan timeout'
  if (report.reason === 'worker_failed') return 'scan interrupted'
  if (report.reason === 'revision_mismatch') return 'snapshot mismatch'
  const { repository, sha, digest } = report.source
  if (!digest) return 'acquisition failure'
  if (!isDeepStrictEqual(report.target, target)) return 'target regression'
  if (
    repository !== expected.repository ||
    sha !== expected.sha ||
    digest !== expected.digest ||
    !isDeepStrictEqual(report.source, {
      kind: 'github',
      repository,
      sha,
      digest,
      directory: '.',
      paths: expected.paths,
      omissions: [],
    })
  )
    return 'snapshot mismatch'
  const coverage = expected.incomplete ? 'incomplete' : 'complete'
  const reason = expected.incomplete ? 'review_required' : 'scan_complete'
  const confidence = expected.incomplete ? 'uncertain' : 'confirmed'
  if (
    !isDeepStrictEqual(report.contract, expected.contract) ||
    report.highestSeverity !==
      (expected.warnings.length ? 'warning' : 'none') ||
    report.coverage !== coverage ||
    report.verdict !== coverage ||
    report.reason !== reason ||
    code !== (expected.incomplete ? 2 : 0) ||
    report.findings.some(
      (f) => f.severity !== 'warning' || f.confidence !== confidence,
    ) ||
    !isDeepStrictEqual(
      report.findings.map((f) => f.code),
      expected.warnings,
    ) ||
    !isDeepStrictEqual(
      report.findings.map((f) => [f.phase, f.path, f.line, f.endLine]),
      expected.locations ?? [],
    )
  )
    return 'classification regression'
  return 'matched'
}

const guidance = {
  'acquisition failure':
    'Inspect access, archive limits and the acquisition diagnostic before comparing snapshots.',
  'DNS failure': 'Check runner DNS for GitHub and codeload before retrying.',
  'GitHub access or download failure':
    'Check public access, API limits and upstream availability.',
  'scan timeout': 'Check network latency and the worker deadline.',
  'scan interrupted': 'Check runner and worker termination logs.',
  'invalid evidence':
    'Inspect CLI output format, exit status and report consistency.',
  'target regression':
    'Compare the CLI defaults with Node 24, npm 11, Linux x64.',
  'snapshot mismatch':
    'Compare the pinned revision, digest, paths and omissions.',
  'classification regression':
    'Review the onboarding contract, diagnostics and verdict against the approved baseline.',
}

function evaluate(expected) {
  const { failure, report, code } = scan(expected)
  const result = failure ?? classify(expected, { report, code })
  // Print only validated provenance, never paths or untrusted diagnostic text.
  const source = report && validators.scan(report) ? report.source : null
  status(
    `${expected.repository} @ ${expected.sha} — ${result}. Resolved ${source?.sha ?? 'unavailable'}, digest ${source?.digest ?? 'unavailable'}. ${guidance[result] ?? ''}`.trimEnd(),
  )
  return result
}

if (import.meta.main) {
  assert.equal(
    new Set(snapshots.map((snapshot) => snapshot.repository)).size,
    4,
  )
  for (const expected of snapshots) {
    assert.match(expected.sha, /^[0-9a-f]{40}$/)
    let result = evaluate(expected)
    if (['GitHub access or download failure', 'DNS failure'].includes(result)) {
      status(expected.repository + ' — acquisition failed. Retrying once.')
      await delay(3000)
      result = evaluate(expected)
    }
    if (result !== 'matched') process.exitCode = 1
  }
}
