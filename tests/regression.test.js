import { validateRun } from '../src/verify.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseReport } from '../src/dashboard/data.js'
import { validators, page } from '../src/dashboard/render.js'

import { authorize, checkRecords } from '../tools/evaluations.mjs'
import { digest } from '../src/manifest.js'
import { prepare } from '../src/repair.js'
import { operationPlan, operationDigest } from '../src/operation.js'

for (const [id, reason] of [
  ['R1', 'lifecycle_unsupported'],
  ['R5 empty cache', 'dependency_ineligible'],
  ['R5 populated cache', 'dependency_ineligible'],
]) {
  test(id + ' blocks before calling any tool', async (t) => {
    const dir = fs.mkdtempSync(join(tmpdir(), 'cc-regression-'))
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
    const root = join(dir, 'project')
    let cache = join(dir, 'cache')
    fs.mkdirSync(cache)
    fs.cpSync('examples/already-correct', root, { recursive: true })
    const file = join(root, 'package.json')
    const pkg = JSON.parse(fs.readFileSync(file))
    if (id === 'R1') pkg.scripts.prestart = 'exit 1'
    else {
      const dependency = JSON.parse(fs.readFileSync('package-lock.json'))
        .packages['node_modules/semver']
      pkg.dependencies = { semver: dependency.version }
      const lock = join(root, 'package-lock.json')
      const data = JSON.parse(fs.readFileSync(lock))
      data.packages[''].dependencies = pkg.dependencies
      data.packages['node_modules/semver'] = dependency
      fs.writeFileSync(lock, JSON.stringify(data))
      const app = join(root, 'app.mjs')
      fs.writeFileSync(app, "import 'semver'\n" + fs.readFileSync(app))
      if (id.includes('populated')) {
        // Use the actual registry tarball cached by CleanClone's own npm ci.
        cache = spawnSync('npm', ['config', 'get', 'cache'])
          .stdout.toString()
          .trim()
        const keys = spawnSync('npm', [
          'cache',
          'ls',
          'semver@' + dependency.version,
          '--offline',
        ])
        assert.equal(keys.status, 0)
        assert.ok(
          keys.stdout.includes(data.packages['node_modules/semver'].resolved),
        )
      }
    }
    fs.writeFileSync(file, JSON.stringify(pkg))
    const result = spawnSync(
      process.execPath,
      ['src/cli.js', 'verify', root, '--image', '0'.repeat(64), '--plan'],
      { env: { PATH: '', npm_config_cache: cache, HOME: dir } },
    )
    assert.equal(result.status, 2)
    const r = JSON.parse(result.stdout)
    assert.equal(r.reason, reason)
    assert.equal(r.verdict, 'blocked')
    assert.deepEqual(r.runs, [])
    assert.ok(!r.findings.some((f) => f.code === 'undeclared_dependency'))
    const html = await page({
      Report: parseReport(result.stdout.toString(), validators),
    })
    assert.ok(html.includes('blocked · ' + reason + ' · exit 2'))
  })
}

test('trusted grants bind revision, expiry, environment, source, generation and candidate separately', () => {
  const name = 'missing-lock'
  const root = 'examples/' + name
  const { baseline, generation, candidate } = prepare(root, {})
  const revision = 'a'.repeat(40)
  const environment = digest('test environment')
  const grant = {
    source: baseline.sourceDigest,
    patch: candidate.patchDigest,
    lock: digest(generation.lock),
  }
  for (const op of [baseline, generation, candidate]) {
    const argvDigest = digest(['test', op.variant])
    grant[op.variant] = {
      argvDigest,
      executionDigest: operationDigest(
        environment,
        op.variant,
        op.sourceDigest,
        op.failure,
        op.patchDigest,
        operationPlan(op, argvDigest, digest),
        digest,
      ),
    }
  }
  const policy = {
    revision,
    environment,
    image: 'a'.repeat(64),
    expires: Date.now() + 600000,
    fixtures: { [name]: grant },
  }
  const validate = (p) => authorize(p, revision, name, root)
  assert.deepEqual(validate(policy), [
    '--image',
    policy.image,
    '--trust',
    grant.baseline.executionDigest,
    '--generate',
    grant.generate.executionDigest,
    '--approve',
    grant.candidate.executionDigest,
  ])
  for (const changes of [
    { revision: 'b'.repeat(40) },
    { expires: Date.now() },
    { environment: digest('other') },
  ])
    assert.throws(() => validate({ ...policy, ...changes }))
  for (const changes of [
    { source: digest('other') },
    { patch: digest('other') },
    { lock: digest('other') },
    { generate: undefined },
    { generate: grant.baseline },
    { candidate: grant.generate },
  ])
    assert.throws(() =>
      validate({ ...policy, fixtures: { [name]: { ...grant, ...changes } } }),
    )
})

test('missing external authorization blocks the trusted entry point', () => {
  const child = spawnSync(process.execPath, ['tools/evaluations.mjs'], {
    env: { PATH: '' },
  })
  assert.equal(child.status, 2)
  assert.equal(child.stdout.length, 0)
})

test('repeatability rejects duplicated runs, drift, cleanup loss and wrong results', () => {
  // Exercise the reducer only. These synthetic IDs never count as evaluations.
  let id = 0
  const records = Array.from({ length: 3 }, () =>
    fs.readdirSync('demo').map((file) => {
      const r = JSON.parse(fs.readFileSync(join('demo', file)))
      return {
        name: file.slice(0, -5),
        exit: r.exitCode,
        verdict: r.verdict,
        reason: r.reason,
        source: r.source.digest,
        patch: r.candidate?.patchDigest,
        environment: digest('test'),
        runs: r.runs.map((a) => ({
          outcome: a.outcome,
          cleanup: a.cleanup,
          id: String(++id).padStart(36, '0'),
          execution: digest([file, a.variant]),
          count: a.responses?.length,
        })),
      }
    }),
  ).flat()
  checkRecords(records)
  assert.throws(() => checkRecords(records.slice(1)))
  for (const change of [
    (r) => (r.runs[0].id = records[0].runs[0].id),
    (r) => (r.environment = digest('changed')),
    (r) => (r.runs[0].cleanup = 'uncertain'),
    (r) => (r.verdict = 'failed'),
    (r) => (r.runs[0].outcome = 'wrong'),
    (r) => (r.runs[0].count = 0),
  ]) {
    const copy = structuredClone(records)
    change(copy[5])
    assert.throws(() => checkRecords(copy))
  }
})

test('a late first valid response cannot satisfy sustained readiness', () => {
  const report = JSON.parse(fs.readFileSync('demo/already-correct.json'))
  const run = report.runs[0]
  const { baseline } = prepare('examples/already-correct', {})
  run.samples = [14990]
  run.responses = [{ ...run.responses[0], elapsed: 14990 }]
  assert.equal(validateRun(run, baseline), false)
  run.probe = run.outcome = 'readiness_timeout'
  assert.equal(validateRun(run, baseline), true)
  run.responses[0].attributed = false
  assert.equal(validateRun(run, baseline), false)
  assert.throws(() => parseReport(JSON.stringify(report), validators))
})

test('drift fields cannot smuggle extra content into an accepted report', () => {
  const r = JSON.parse(fs.readFileSync('demo/already-correct.json'))
  r.drift = { expected: r.environmentDigest, observed: 'private text' }
  assert.throws(() => parseReport(JSON.stringify(r), validators))
})
