import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { prepare } from '../src/repair.js'
import { validateRun } from '../src/verify.js'
import { digest } from '../src/manifest.js'

function copy(t, name = 'already-correct') {
  const path = fs.mkdtempSync(join(tmpdir(), 'cc-review-'))
  t.after(() => fs.rmSync(path, { recursive: true, force: true }))
  fs.cpSync('examples/' + name, path, { recursive: true })
  return path
}
test('a renamed service with another missing script yields a one-line README diff', (t) => {
  const dir = copy(t, 'stale-script')
  const file = join(dir, 'README.md')
  const original = fs.readFileSync(file, 'utf8').replace('run dev', 'run serve')
  fs.writeFileSync(file, original)
  const { baseline, candidate, diff } = prepare(dir, {})
  assert.equal(baseline.start[2], 'serve')
  assert.match(diff, /@@ -6,3 \+6,3 @@\n npm ci\n-npm run serve\n\+npm start\n/)
  assert.equal(candidate.patchDigest, digest(diff))
  assert.deepEqual(candidate.files, {
    ...baseline.files,
    'README.md': original.replace('npm run serve', 'npm start'),
  })
  assert.equal(fs.readFileSync(file, 'utf8'), original)
})
test('an approved lock proposal adds just a root entry and never writes the input', (t) => {
  const dir = copy(t, 'missing-lock')
  const { generation, candidate, diff } = prepare(dir, {})
  assert.ok(
    generation.install.includes('--offline') &&
      generation.install.includes('--ignore-scripts'),
  )
  assert.deepEqual(Object.keys(JSON.parse(generation.lock).packages), [''])
  assert.equal(candidate.files['package-lock.json'], generation.lock)
  assert.match(diff, /^--- \/dev\/null\n\+\+\+ b\/package-lock.json/)
  assert.equal(fs.existsSync(join(dir, 'package-lock.json')), false)
})
for (const [name, change, reason] of [
  [
    'prestart',
    (pkg) => (pkg.scripts.prestart = 'node app.mjs'),
    'lifecycle_unsupported',
  ],
  [
    'delegation',
    (pkg) => (pkg.scripts.start = 'npm run dev'),
    'lifecycle_unsupported',
  ],
  [
    'registry dependency',
    (pkg) => (pkg.dependencies = { demo: '1.0.0' }),
    'dependency_ineligible',
  ],
]) {
  test('reject ' + name + ' before execution', (t) => {
    const dir = copy(t)
    const path = join(dir, 'package.json')
    const pkg = JSON.parse(fs.readFileSync(path))
    change(pkg)
    fs.writeFileSync(path, JSON.stringify(pkg))
    assert.throws(() => prepare(dir, {}), { message: reason })
  })
}
test('block an extra source statement even after a valid listener', (t) => {
  const dir = copy(t)
  fs.appendFileSync(join(dir, 'app.mjs'), "process.on('exit',()=>{})")
  assert.throws(() => prepare(dir, {}), /lifecycle_unsupported/)
})
test('block hidden configuration, symlinks and additional files', (t) => {
  for (const name of ['.npmrc', 'postinstall.js', 'pointer']) {
    const dir = copy(t)
    if (name === 'pointer') fs.symlinkSync('README.md', join(dir, name))
    else fs.writeFileSync(join(dir, name), '')
    assert.throws(() => prepare(dir, {}))
  }
})
test('reject remote or incomplete grants without echoing the input', () => {
  for (const args of [
    ['https://github.com/owner/repo', '--plan'],
    ['examples/stale-script', '--approve', 'sha256:' + '0'.repeat(64)],
  ]) {
    const r = spawnSync(
      process.execPath,
      [
        'src/cli.js',
        'verify',
        args[0],
        '--image',
        'a'.repeat(64),
        ...args.slice(1),
      ],
      { encoding: 'utf8' },
    )
    assert.equal(r.status, 3)
    assert.deepEqual(JSON.parse(r.stdout).runs, [])
    assert.ok(!r.stdout.includes(args[0]))
  }
})
test('reject contradictory readiness, ownership, shutdown and timing evidence', () => {
  const { baseline } = prepare('examples/already-correct', {})
  const samples = [250, 770, 1290]
  const good = {
    samples,
    listener: true,
    emptyTree: true,
    intact: true,
    isolated: true,
    signal: 'SIGTERM',
    startExit: null,
    install: 0,
    output: { stdout: 1, stderr: 0 },
    outcome: 'ready',
    responses: samples.map((elapsed) => ({
      elapsed,
      attributed: true,
      status: 200,
      body: { ok: true },
      reason: null,
    })),
  }
  assert.ok(validateRun(good, baseline))
  for (const mutate of [
    (r) => (r.responses[0].attributed = false),
    (r) => (r.responses[1].body.ok = false),
    (r) => (r.responses[2].status = 503),
    (r) => (r.samples[2] = 850),
    (r) => (r.intact = false),
    (r) => (r.emptyTree = false),
    (r) => (r.output.stderr = 262145),
    (r) => (r.startExit = 1),
    (r) => (r.listener = false),
    (r) => (r.signal = 'SIGKILL'),
  ]) {
    const bad = structuredClone(good)
    mutate(bad)
    assert.equal(validateRun(bad, baseline), false)
  }
})

for (const name of ['missing-lock', 'stale-script']) {
  test('unified patch applies to a disposable copy of ' + name, (t) => {
    const dir = copy(t, name)
    const { candidate, diff } = prepare(dir, {})
    const applied = spawnSync('git', ['apply', '-'], {
      cwd: dir,
      input: diff,
      encoding: 'utf8',
    })
    assert.equal(applied.status, 0, applied.stderr)
    for (const [path, data] of Object.entries(candidate.files))
      assert.equal(fs.readFileSync(join(dir, path), 'utf8'), data)
  })
}

for (const [label, transform] of [
  ['query', (s) => s.replace('/health', '/health?check=ready')],
  ['fragment', (s) => s.replace('/health', '/health#other')],
  [
    'extra command',
    (s) => s.replace('npm start', 'export PORT=4321\nnpm start'),
  ],
  ['unsupported shell', (s) => s.replace('npm ci', 'false\nnpm ci')],
  ['extra block', (s) => s + '\n~~~sh\nexport PORT=4321\n~~~\n'],
])
  test('review: reject ' + label + ' before approval', (t) => {
    const dir = copy(t)
    const path = join(dir, 'README.md')
    fs.writeFileSync(path, transform(fs.readFileSync(path, 'utf8')))
    assert.throws(() => prepare(dir, {}))
  })

test('review: reject an unclosed fence instead of inventing trailing patch context', (t) => {
  const dir = copy(t, 'stale-script')
  const path = join(dir, 'README.md')
  const health = fs
    .readFileSync(path, 'utf8')
    .split('\n')
    .find((l) => l.includes('GET'))
  fs.writeFileSync(path, health + '\n\n~~~sh\nnpm ci\nnpm run dev\n')
  assert.throws(() => prepare(dir, {}))
})
for (const newline of ['\n', '\r\n'])
  test('review: patch closing fence at EOF ' + JSON.stringify(newline), (t) => {
    const dir = copy(t, 'stale-script')
    const path = join(dir, 'README.md')
    const health = fs
      .readFileSync(path, 'utf8')
      .split('\n')
      .find((l) => l.includes('GET'))
    const text = [health, '', '~~~sh', 'npm ci', 'npm run dev', '~~~'].join(
      newline,
    )
    fs.writeFileSync(path, text)
    const { diff, candidate } = prepare(dir, {})
    const applied = spawnSync('git', ['apply', '-'], {
      cwd: dir,
      input: diff,
      encoding: 'utf8',
    })
    assert.equal(applied.status, 0, applied.stderr)
    assert.equal(
      fs.readFileSync(path, 'utf8'),
      text.replace('npm run dev', 'npm start'),
    )
    assert.equal(candidate.files['README.md'], fs.readFileSync(path, 'utf8'))
  })
const readyEvidence = {
  isolated: true,
  intact: true,
  emptyTree: true,
  listener: true,
  signal: 'SIGTERM',
  startExit: null,
  install: 0,
  output: { stdout: 1, stderr: 0 },
  outcome: 'ready',
  samples: [200, 720, 1240],
  responses: [200, 720, 1240].map((elapsed) => ({
    elapsed,
    status: 200,
    body: { ok: true },
    reason: null,
    attributed: true,
  })),
}
for (const field of ['isolated', 'intact', 'emptyTree', 'listener'])
  test('review: reject string ' + field, () => {
    assert.equal(
      validateRun(
        { ...readyEvidence, [field]: 'false' },
        prepare('examples/already-correct', {}).baseline,
      ),
      false,
    )
  })
for (const [name, outcome, change] of [
  ['missing-lock', 'lock_missing', { install: 1 }],
  ['stale-script', 'script_missing', { startExit: 1 }],
  ['undeclared-import', 'undeclared_dependency', { startExit: 1 }],
])
  test('review: reject readiness alongside ' + outcome, () => {
    assert.equal(
      validateRun(
        { ...readyEvidence, ...change, outcome },
        prepare('examples/' + name, {}).baseline,
      ),
      false,
    )
  })
test('review: reject malformed status evidence', () => {
  const responses = [100, 800, 14500].map((elapsed) => ({
    elapsed,
    attributed: true,
    status: null,
    reason: 'status_mismatch',
  }))
  assert.equal(
    validateRun(
      { ...readyEvidence, responses, samples: [], outcome: 'status_mismatch' },
      prepare('examples/already-correct', {}).baseline,
    ),
    false,
  )
})

test('review: query suffix never becomes the plain M2 health path', async (t) => {
  const { analyze } = await import('../src/scan/analyze.js')
  const { local } = await import('../src/scan/acquire.js')
  const dir = copy(t)
  const path = join(dir, 'README.md')
  fs.writeFileSync(
    path,
    fs.readFileSync(path, 'utf8').replace('/health', '/health?check=ready'),
  )
  const r = analyze(local(dir), {
    node: '24',
    npm: '11',
    os: 'linux',
    arch: 'x64',
  })
  assert.ok(r.findings.some((f) => f.code === 'health_ambiguous'))
  assert.equal(r.contract.path, undefined)
})
