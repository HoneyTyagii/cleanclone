import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { canonical, executionDigest, digest } from '../src/manifest.js'
import { owned, checkHost, Blocked } from '../src/runner.js'

function cli(...args) {
  return spawnSync(process.execPath, ['src/cli.js', ...args], {
    encoding: 'utf8',
  })
}
test('help and version succeed without starting Podman', () => {
  for (const flag of ['-h', '--help', '-v', '--version']) {
    const r = cli(flag)
    assert.equal(r.status, 0)
    assert.match(r.stdout, /0\.1\.0-m1/)
  }
})
test('invalid flags and remote or path inputs are rejected without echoing them', () => {
  for (const args of [
    ['doctor', '--image'],
    ['doctor', '--image', 'latest'],
    ['--help', 'extra'],
    ['verify', './example'],
    ['scan', 'https://secret.invalid'],
    ['doctor', '--image', 'a'.repeat(64), 'extra'],
  ]) {
    const r = cli(...args)
    assert.equal(r.status, 3)
    assert.equal(JSON.parse(r.stdout).reason, 'invalid_arguments')
    assert.doesNotMatch(r.stdout, /secret/)
  }
})
test('unavailable engine blocks and never falls back to host', () => {
  const r = spawnSync(process.execPath, ['src/cli.js', 'doctor'], {
    encoding: 'utf8',
    env: { PATH: '/nonexistent' },
  })
  assert.equal(r.status, 2)
  assert.equal(JSON.parse(r.stdout).verdict, 'blocked')
})
test('canonical hash ignores key order, preserves argument order and binds profile', () => {
  const a = { argv: ['npm', 'start'], limits: { cpu: 1, pids: 128 } }
  assert.equal(
    canonical(a),
    '{"argv":["npm","start"],"limits":{"cpu":1,"pids":128}}',
  )
  assert.equal(
    digest(a),
    digest({ limits: { pids: 128, cpu: 1 }, argv: a.argv }),
  )
  assert.notEqual(digest(a), digest({ ...a, argv: a.argv.toReversed() }))
  assert.notEqual(
    executionDigest(a, { op: 'start' }),
    executionDigest({ ...a, image: 'changed' }, { op: 'start' }),
  )
  assert.notEqual(
    executionDigest(a, { op: 'start' }),
    executionDigest(a, { op: 'generate' }),
  )
})
test('reject invalid JSON and unpaired surrogates', () => {
  for (const v of [NaN, Infinity, undefined, Symbol(), new Date(), '\ud800'])
    assert.throws(() => canonical(v), TypeError)
})
test('missing mandatory controls fail closed', () => {
  const host = {
    serviceIsRemote: false,
    security: { rootless: true, seccompEnabled: true },
    cgroupVersion: 'v2',
    cgroupControllers: ['cpu', 'memory', 'pids'],
    ociRuntime: { name: 'crun', version: '1' },
  }
  const check = (overrides) =>
    checkHost({ host: { ...host, ...overrides }, version: { Version: '6' } })
  assert.equal(check({}).rootless, true)
  for (const bad of [
    { security: {} },
    { serviceIsRemote: true },
    { cgroupVersion: 'v1' },
    ...host.cgroupControllers.map((c) => ({
      cgroupControllers: host.cgroupControllers.filter((x) => x !== c),
    })),
  ])
    assert.throws(() => check(bad), Blocked)
})
test('cleanup requires matching label, unique name and exact recorded ID', () => {
  const name = 'cc-m1-12345678-abcd-4321-aaaa-123456789abc'
  const id = 'a'.repeat(64)
  const container = {
    Name: name,
    Id: id,
    Config: { Labels: { 'io.cleanclone.m1': name } },
  }
  assert.ok(owned({ name, id }, container))
  assert.ok(owned({ name }, container))
  assert.ok(!owned({ name, id: 'b'.repeat(64) }, container))
  assert.ok(!owned({ name, id }, { ...container, Name: 'other' }))
  assert.ok(!owned({ name, id }, { ...container, Config: {} }))
})

test('each changed effective control blocks an otherwise successful probe', async () => {
  const { effective, limits } = await import('../src/profile.js')
  const good = {
    limits,
    storage: { temp: true, work: true },
    isolated: true,
    restricted: true,
    mounts: true,
    loopbackOnly: true,
    egressDenied: true,
    cpuThrottled: true,
    memoryEnforced: true,
    pidDenied: true,
  }
  assert.equal(effective(good), true)
  for (const key of Object.keys(limits))
    assert.equal(
      effective({ ...good, limits: { ...limits, [key]: limits[key] + 1 } }),
      false,
    )
  for (const key of [
    'restricted',
    'mounts',
    'loopbackOnly',
    'egressDenied',
    'cpuThrottled',
    'memoryEnforced',
    'pidDenied',
  ])
    assert.equal(effective({ ...good, [key]: false }), false)
})

import { files, matches, policy } from '../src/closed.js'
import { hierarchy } from '../src/hierarchy.js'
test('closed profile admits only the reviewed bytes and normal lifecycle', () => {
  assert.equal(
    digest(files),
    'sha256:b248fb6945acb073f4df9c617db6291acd9dd29466a362ef57a2eeb026dfed24',
  )
  assert.ok(matches(files, files))
  for (const file of Object.keys(files)) {
    const candidate = { ...files }
    delete candidate[file]
    assert.ok(!matches(candidate, files))
    assert.ok(!matches({ ...files, [file]: files[file] + ' ' }, files))
  }
  for (const name of [
    '.npmrc',
    'binding.gyp',
    'node_modules',
    'npm-shrinkwrap.json',
  ])
    assert.ok(!matches({ ...files, [name]: '' }, files))
  for (const scripts of [
    { prestart: 'exit 7' },
    { start: 'npm run serve' },
    { prepare: 'exit 1' },
  ]) {
    const pkg = JSON.parse(files['package.json'])
    Object.assign(pkg.scripts, scripts)
    assert.ok(
      !matches({ ...files, 'package.json': JSON.stringify(pkg) }, files),
    )
  }
  for (const code of [
    'spawnSync("npm")',
    'try { spawnSync("npm") } catch {}',
    'process.on("SIGTERM",delegate)',
    'process.execve()',
  ]) {
    assert.ok(
      !matches({ ...files, 'server.cjs': files['server.cjs'] + code }, files),
    )
  }
  for (const cmd of [policy.install, policy.start]) {
    assert.ok(cmd.includes('--offline'))
    assert.ok(!cmd.some((x) => x.includes('ignore-scripts')))
  }
})
test('stricter or unreadable ancestor never qualifies', () => {
  const leaf = {
    'cpu.max': '100000 100000',
    'memory.max': '536870912',
    'memory.swap.max': '0',
    'pids.max': '128',
  }
  const check = (parent) =>
    hierarchy(42, (path) =>
      path.startsWith('/proc/')
        ? '0::/parent/leaf'
        : (path.includes('/leaf/') ? leaf : parent)[path.split('/').at(-1)],
    )
  assert.ok(check(leaf))
  for (const key of ['cpu.max', 'memory.max', 'pids.max'])
    assert.ok(
      !check({ ...leaf, [key]: key === 'cpu.max' ? '50000 100000' : '10' }),
    )
  assert.ok(!check({ ...leaf, 'memory.max': 'unknown' }))
})

import Ajv from 'ajv/dist/2020.js'
import schema from '../src/doctor.schema.json' with { type: 'json' }
test('schema rejects a successful verdict with two unisolated runs', () => {
  const validate = new Ajv().compile(schema)
  const bad = {
    schemaVersion: 1,
    version: '0.1.0-m1',
    mode: 'doctor',
    reason: 'closed_control_passed',
    verdict: 'feasible',
    exitCode: 0,
    cleanup: 'confirmed',
    executionDigest: 'sha256:' + 'a'.repeat(64),
    observedDigest: 'sha256:' + 'b'.repeat(64),
    runs: [{ isolated: false }, { isolated: false }],
  }
  assert.equal(validate(bad), false)
})
