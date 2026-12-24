import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { gzipSync } from 'node:zlib'
import { buffer } from 'node:stream/consumers'
import tar from 'tar-stream'
import { local, remote, archive } from '../src/scan/acquire.js'
import { analyze } from '../src/scan/analyze.js'

const target = { node: '24', npm: '11', os: 'linux', arch: 'x64' }
const instructions = 'Use Node.js 24.\n\n~~~sh\nnpm ci\nnpm start\n~~~'
function project(code = '', pkg = {}, extra = {}) {
  const files = new Map(
    Object.entries({
      'package.json': JSON.stringify({
        name: 'sample',
        scripts: { start: 'node app.js' },
        ...pkg,
      }),
      'package-lock.json': JSON.stringify({
        lockfileVersion: 3,
        packages: { '': { name: 'sample' } },
      }),
      'README.md': instructions,
      'app.js': code,
      ...extra,
    }),
  )
  return { files, source: { paths: [...files.keys()], omissions: [] } }
}
const check = (...args) =>
  analyze(project(...args), target).findings.map((f) => f.code)
function temp(t) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'cc-static-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}
function cli(...args) {
  const r = spawnSync(process.execPath, ['src/cli.js', 'scan', ...args], {
    encoding: 'utf8',
    timeout: 35000,
  })
  assert.equal(r.signal, null, r.stderr)
  return r
}
for (const [name, expected] of Object.entries({
  'already-correct': [],
  'bad-health': ['script_missing', 'health_mismatch'],
  'missing-lock': ['lock_missing'],
  'stale-script': ['script_missing'],
  'undeclared-import': ['undeclared_dependency'],
}))
  test('repeatable snapshot and static evidence for ' + name, (t) => {
    const dir = temp(t)
    let previous
    for (let i = 0; i < 3; i++) {
      const out = join(dir, String(i))
      const r = cli('examples/' + name, '--json', '--out', out)
      const report = JSON.parse(r.stdout)
      assert.equal(r.status, expected.length ? 1 : 0, r.stdout)
      assert.deepEqual(
        report.findings.map((f) => f.code),
        expected,
      )
      assert.ok(
        report.findings.every(
          (f) =>
            f.path &&
            f.confidence === 'confirmed' &&
            (f.line || f.code === 'lock_missing'),
        ),
      )
      assert.deepEqual(report.runs, [])
      assert.equal(report.candidate, null)
      assert.equal(fs.statSync(join(out, 'report.json')).mode & 0o777, 0o600)
      assert.equal(fs.readFileSync(join(out, 'report.json'), 'utf8'), r.stdout)
      if (previous) assert.equal(previous, r.stdout)
      previous = r.stdout
    }
  })
test('Node requirements distinguish match, conflict and unknown', () => {
  for (const [node, result] of [
    ['24', 'match'],
    ['22', 'conflict'],
    [null, 'unknown'],
  ])
    assert.equal(
      analyze(project(), { ...target, node }).contract.requirements[0].result,
      result,
    )
})
test('unknown types and missing metadata cannot appear healthy', () => {
  const sample = project()
  sample.files.delete('package.json')
  const issue = analyze(sample, target).findings.at(-1)
  assert.equal(issue.code, 'unsupported_project')
  assert.equal(issue.line, null)
  assert.match(issue.evidence, /absent/)
  assert.deepEqual(check('', {}, { 'package.json': '[' }), ['invalid_json'])
})
test('ignore comments, static dead branches, builtins, self, aliases and unreachable files', () => {
  assert.deepEqual(
    check(
      "// require('bad')\nif(false) require('bad'); import 'node:fs'; import 'sample/sub'; import '#app'",
      { imports: { '#app': './app.js' } },
      { 'unused.js': "import 'bad'" },
    ),
    [],
  )
})
test('follow local imports, scoped names and npm dependency aliases', () => {
  const dependencies = { '@team/lib': 'npm:other@1.0.0' }
  const lock = {
    lockfileVersion: 3,
    packages: {
      '': { name: 'sample', dependencies },
      'node_modules/@team/lib': { version: '1.0.0' },
    },
  }
  assert.deepEqual(
    check(
      "import './next.js'",
      { dependencies },
      {
        'next.js': "import '@team/lib/a'; export * from '@team/absent/b'",
        'package-lock.json': JSON.stringify(lock),
      },
    ),
    ['undeclared_dependency'],
  )
})
test('optional imports and computed names need review', () => {
  const { findings } = analyze(
    project("try {require('unavailable')} catch {} import(name)"),
    target,
  )
  assert.equal(findings.length, 2)
  assert.ok(findings.every((f) => f.confidence === 'uncertain'))
})
test('shadowed require and constant false short circuit are not confirmed imports', () => {
  const result = analyze(
    project(
      "const require = () => {}; require('unused'); false && require('other')",
    ),
    target,
  )
  assert.ok(result.findings.every((f) => f.severity !== 'blocker'))
})
test('inline npm commands and implicit server.js fallback', () => {
  assert.deepEqual(
    check(
      '',
      { scripts: {} },
      { 'server.js': '', 'README.md': 'Run `npm ci` then `npm start`.' },
    ),
    [],
  )
})
test('ambiguous alternatives, nested packages and non-npm structures', () => {
  assert.ok(
    check('', { workspaces: ['packages/*'] }).includes('unsupported_structure'),
  )
  assert.ok(
    check(
      '',
      {},
      {
        'README.md': instructions.replace(
          'npm start',
          'npm start\nnpm run dev',
        ),
      },
    ).includes('steps_ambiguous'),
  )
  assert.ok(
    check('', { packageManager: 'yarn@1.0.0' }).includes('unsupported_manager'),
  )
})
test('npm, platform and runtime version files', () => {
  assert.deepEqual(
    check(
      '',
      {
        engines: { node: '>=22', npm: '<10' },
        packageManager: 'npm@10.1.0',
        os: ['darwin'],
      },
      { '.nvmrc': '22' },
    ),
    ['npm_conflict', 'npm_conflict', 'node_conflict', 'platform_conflict'],
  )
})
test('README ranges preserve alternatives', () => {
  assert.deepEqual(
    check('', {}, { 'README.md': instructions.replace('24', '22 || 24') }),
    [],
  )
})
test('inconsistent and missing dependency metadata', () => {
  assert.deepEqual(check('', { dependencies: { example: '^1.2.0' } }), [
    'lock_inconsistent',
    'dependency_unlocked',
  ])
  assert.deepEqual(check('', {}, { 'package-lock.json': '{}' }), [
    'lock_unsupported',
  ])
  assert.deepEqual(check('', {}, { 'package-lock.json': '{' }), [
    'invalid_json',
  ])
})
test('legacy metadata and competing locks respect shrinkwrap precedence', () => {
  const older = JSON.stringify({
    lockfileVersion: 2,
    packages: { '': { name: 'sample' } },
  })
  assert.deepEqual(check('', {}, { 'npm-shrinkwrap.json': older }), [
    'competing_locks',
    'lock_outdated',
  ])
})
test('environment values and source bodies stay private, names and defaults survive', () => {
  const data = project(
    'const x=process.env.API_KEY; const y=process.env.UNKNOWN; const port=process.env.PORT || 4321',
    {},
    { '.env.example': 'API_KEY=private-canary' },
  )
  const r = analyze(data, target)
  assert.deepEqual(r.contract.environment, ['API_KEY', 'PORT', 'UNKNOWN'])
  assert.equal(r.contract.defaultPort, 4321)
  assert.deepEqual(
    r.findings.map((f) => f.code),
    ['environment_undocumented'],
  )
  assert.doesNotMatch(JSON.stringify(r), /private-canary/)
})
test('static scan never launches hooks, source or shell syntax and excludes secrets', (t) => {
  const dir = temp(t),
    marker = join(dir, 'marker')
  const input = join(dir, 'project')
  fs.mkdirSync(input)
  const data = project(
    "require('node:fs').writeFileSync(" + JSON.stringify(marker) + ",'x')",
    { scripts: { start: 'node app.js', postinstall: 'touch ' + marker } },
    {
      'README.md': instructions.replace('npm ci', 'npm ci && touch ' + marker),
      '.env': 'TOKEN=hidden',
      '.npmrc': '_authToken=hidden',
    },
  )
  for (const [path, text] of data.files)
    fs.writeFileSync(join(input, path), text)
  const r = cli(input, '--out', join(dir, 'out'))
  assert.equal(r.status, 2)
  assert.match(r.stdout, /command_ambiguous/)
  assert.doesNotMatch(r.stdout, /hidden|marker/)
  assert.ok(!fs.existsSync(marker))
  assert.equal(cli(input, '--out', join(input, 'out')).status, 3)
  assert.ok(!fs.existsSync(join(input, 'out')))
})
test('reject unsafe remote syntax without echoing credentials', () => {
  for (const input of [
    'https://user:secret@github.com/a/b',
    'https://github.com:443/a/b',
    'https://github.com/a/b?secret',
    'http://github.com/a/b',
    'https://github.com/a/..',
  ]) {
    const r = cli(input, '--json')
    assert.equal(r.status, 3)
    assert.doesNotMatch(r.stdout + r.stderr, /secret/)
  }
})
test('local bounds, symlinks, file modes and excluded metadata', (t) => {
  const dir = temp(t),
    file = join(dir, 'test.js')
  fs.writeFileSync(file, 'ok')
  const initial = local(dir).source.digest
  fs.chmodSync(file, 0o700)
  assert.notEqual(initial, local(dir).source.digest)
  fs.writeFileSync(join(dir, '.env'), 'secret')
  assert.deepEqual(local(dir).source.paths, ['test.js'])
  fs.symlinkSync(file, join(dir, 'link'))
  assert.throws(() => local(dir), /unsafe_snapshot/)
  fs.unlinkSync(join(dir, 'link'))
  fs.truncateSync(file, 5242881)
  assert.throws(() => local(dir), /snapshot_limit/)
})
async function pack(entries) {
  const stream = tar.pack()
  const bytes = buffer(stream)
  for (const [name, data = '', type = 'file'] of entries)
    stream.entry({ name, type }, data)
  stream.finalize()
  return gzipSync(await bytes)
}
const sha = 'a'.repeat(40)
const repo = 'https://github.com/test/demo'
test('mock public API resolves default branch, pins archive and validates redirect', async () => {
  const data = await pack([['root/app.js', 'ok']])
  const urls = []
  const snapshot = await remote(repo, undefined, async (url, opts) => {
    assert.equal(opts.credentials, 'omit')
    assert.equal(opts.redirect, 'manual')
    urls.push(url)
    if (url.includes('codeload')) return new Response(data)
    if (url.includes('tarball'))
      return Response.redirect(
        'https://codeload.github.com/test/demo/legacy.tar.gz/' + sha,
      )
    return Response.json(
      url.includes('/commits/') ? { sha } : { default_branch: 'trunk' },
    )
  })
  assert.equal(snapshot.source.sha, sha)
  assert.ok(
    urls[1].endsWith('/commits/trunk') && urls[2].endsWith('/tarball/' + sha),
  )
  assert.equal(snapshot.files.get('app.js'), 'ok')
})
test('rate limits and redirect escapes fail closed', async () => {
  await assert.rejects(
    remote(repo, 'main', async () => new Response('', { status: 429 })),
    /rate_limit/,
  )
  await assert.rejects(
    remote(repo, 'main', async (url) =>
      url.includes('tarball')
        ? Response.redirect('https://evil.invalid/')
        : Response.json({ sha }),
    ),
    /unsafe_redirect/,
  )
})
test('reject traversal, links, duplicate names, multiple roots and truncated gzip', async () => {
  for (const entries of [
    [['r/../x']],
    [['r/x', '', 'symlink']],
    [['r/x'], ['r/x']],
    [['a/x'], ['b/y']],
    [['/abs']],
  ]) {
    const data = await pack(entries)
    await assert.rejects(archive([data], sha))
  }
  await assert.rejects(archive([(await pack([['r/x']])).subarray(0, -6)], sha))
})

test('output cannot enter the project through an input symlink', (t) => {
  const dir = temp(t)
  const root = join(dir, 'root')
  fs.mkdirSync(root)
  fs.symlinkSync(root, join(dir, 'alias'))
  assert.equal(cli(join(dir, 'alias'), '--out', join(root, 'report')).status, 3)
  assert.ok(!fs.existsSync(join(root, 'report')))
})
test('environment destructuring, dynamic access and example names', () => {
  const r = analyze(
    project(
      'const { HOST, USER: name } = process.env; const x=process.env[key]',
      {},
      { '.env.example': 'HOST=example' },
    ),
    target,
  )
  assert.deepEqual(r.contract.environment, ['HOST', 'USER'])
  assert.deepEqual(
    r.findings.map((f) => f.code),
    ['environment_undocumented', 'dynamic_environment'],
  )
})
test('an unrelated mention of a variable is insufficient evidence', () => {
  assert.deepEqual(
    check(
      'console.log(process.env.NODE)',
      {},
      { 'README.md': instructions + '\n\nNODE is a heading.' },
    ),
    ['environment_undocumented'],
  )
})
test('an unresolved npm start is a known missing script', () => {
  assert.deepEqual(check('', { scripts: {} }), ['script_missing'])
})
test('credential-shaped invalid dependency names cannot reach diagnostics', () => {
  const r = analyze(
    project('', { dependencies: { 'https://user:secret@example.org': '1' } }),
    target,
  )
  assert.doesNotMatch(JSON.stringify(r), /secret/)
  assert.equal(r.findings[0].code, 'manifest_invalid')
})
test('archive bounds reject large members and excessive compressed bytes', async () => {
  const big = await pack([['root/x', Buffer.alloc(5242881)]])
  await assert.rejects(archive([big], sha), /snapshot_limit/)
  await assert.rejects(archive([Buffer.alloc(20971521)], sha), /snapshot_limit/)
})
test('conflicting health paths never produce a confirmed contradiction', () => {
  const r = analyze(
    project(
      '',
      {},
      {
        'README.md':
          instructions +
          '\nGET http://localhost:80/a HTTP 200 `{"x":true}`\nGET http://localhost:80/b HTTP 200 `{"x":false}`',
      },
    ),
    target,
  )
  assert.deepEqual(
    r.findings.map((f) => f.code),
    ['health_ambiguous'],
  )
})

test('sensitive example assignments are data, even when they resemble documented commands', () => {
  const result = analyze(
    project(
      'process.env.API_KEY',
      {},
      { '.env.example': 'API_KEY=do-not-print' },
    ),
    target,
  )
  assert.deepEqual(result.findings, [])
  assert.doesNotMatch(JSON.stringify(result), /do-not-print/)
})
test('an ambiguous optional install must not imply a confirmed ci failure', () => {
  const p = project(
    '',
    {},
    { 'README.md': instructions.replace('npm ci', 'npm install\nnpm ci') },
  )
  p.files.delete('package-lock.json')
  const r = analyze(p, target)
  assert.ok(r.findings.every((f) => f.severity !== 'blocker'))
})
test('an environment file that doubles as a script stays excluded', (t) => {
  const dir = temp(t)
  fs.writeFileSync(join(dir, '.env.example.js'), 'invalid')
  assert.deepEqual(local(dir).source.paths, [])
})
test('a local import outside scope cannot become a confirmed missing dependency', () => {
  const r = analyze(project("import '../outside.js'"), target)
  assert.equal(r.findings[0].confidence, 'uncertain')
})
test('major target intersects the entire documented constraint', () => {
  const p = project(
    '',
    {},
    { 'README.md': instructions.replace('24', '>=20 <23') },
  )
  assert.equal(analyze(p, target).contract.requirements[0].result, 'conflict')
})
test('unexpected script text stays out of evidence', () => {
  const r = analyze(
    project('', { scripts: { start: 'TOKEN=canary node index.js' } }),
    target,
  )
  assert.doesNotMatch(JSON.stringify(r), /canary/)
  assert.equal(r.findings[0].code, 'unsupported_launch')
})

import Ajv from 'ajv'
import schema from '../src/scan/schema.json' with { type: 'json' }
import { summarize } from '../src/scan/index.js'
import { gunzipSync } from 'node:zlib'

test('review: detect mutation after an earlier file closes', (t) => {
  const dir = temp(t)
  for (const name of ['a.js', 'b.js']) fs.writeFileSync(join(dir, name), 'old')
  const close = fs.closeSync
  let changed = false
  t.mock.method(fs, 'closeSync', (fd) => {
    const path = fs.readlinkSync('/proc/self/fd/' + fd)
    close(fd)
    if (!changed && path.endsWith('.js')) {
      changed = true
      fs.writeFileSync(path, 'new')
    }
  })
  assert.throws(() => local(dir), /snapshot_changed/)
  assert.ok(changed)
})
for (const paths of [
  ['r/a', 'r/a/b'],
  ['r/a/b', 'r/a'],
])
  test('review: reject file and child ' + paths.join(','), async () => {
    const bytes = await pack(paths.map((p) => [p, 'x']))
    await assert.rejects(archive([bytes], sha))
  })
test('review: require tar terminators after padded file content', async () => {
  const bytes = await pack([['r/a', Buffer.alloc(2048)]])
  for (const cut of [512, 1024])
    await assert.rejects(
      archive([gzipSync(gunzipSync(bytes).subarray(0, -cut))], sha),
    )
})
test('review: preserve resolved repository and SHA on archive failure', async () => {
  await assert.rejects(
    remote(repo, 'main', async (url) =>
      url.includes('/commits/')
        ? Response.json({ sha })
        : new Response('', { status: 429 }),
    ),
    (err) =>
      err.source?.sha === sha &&
      err.source.repository === 'test/demo' &&
      err.source.digest === null,
  )
})
test('review: mutable install reports stale lock as warnings', () => {
  const p = project(
    '',
    { dependencies: { demo: '^1.0.0' } },
    { 'README.md': instructions.replace('npm ci', 'npm install') },
  )
  const r = analyze(p, target)
  assert.equal(r.findings.length, 2)
  assert.ok(r.findings.every((f) => f.severity === 'warning'))
})
test('review: distinguish mandatory peers from optional peers', () => {
  const peerDependencies = { demo: '^1.0.0' }
  const lock = JSON.stringify({
    lockfileVersion: 3,
    packages: { '': { name: 'sample', peerDependencies } },
  })
  for (const optional of [false, true])
    assert.deepEqual(
      check(
        '',
        { peerDependencies, peerDependenciesMeta: { demo: { optional } } },
        { 'package-lock.json': lock },
      ),
      optional ? [] : ['dependency_unlocked'],
    )
})
for (const version of ['22+', '18 or higher'])
  test('review: minimum Node ' + version, () => {
    assert.deepEqual(
      check('', {}, { 'README.md': instructions.replace('24', version) }),
      [],
    )
  })
test('review: disjoint requirements within one major conflict', () => {
  assert.ok(
    check(
      '',
      { engines: { node: '>=24.1 <24.2' } },
      { 'README.md': instructions.replace('24', '24.3') },
    ).includes('node_conflict'),
  )
})
test('review: directory ambiguity cannot confirm root script or lock failures', () => {
  const p = project(
    '',
    {},
    {
      'README.md': instructions
        .replace('npm ci', 'cd service\nnpm ci')
        .replace('npm start', 'npm run dev'),
      'service/package.json': '{"scripts":{"dev":"node app.js"}}',
    },
  )
  p.files.delete('package-lock.json')
  const r = analyze(p, target)
  assert.equal(r.contract.directory, null)
  assert.ok(r.findings.some((f) => f.code === 'directory_ambiguous'))
  assert.ok(r.findings.every((f) => f.severity !== 'blocker'))
})
test('review: explicit negative instructions are not launch steps', () => {
  assert.deepEqual(
    check(
      '',
      {},
      { 'README.md': instructions + '\nDo not use `npm run dev`.' },
    ),
    [],
  )
})
test('review: ESM URL query and fragment resolve the source file', () => {
  assert.deepEqual(
    check(
      "import './util.js?cache=1#fragment'",
      { type: 'module' },
      { 'util.js': "import 'absent'" },
    ),
    ['undeclared_dependency'],
  )
})
test('review: recognize Node createRequire with renamed factory and require', () => {
  for (const [factory, load] of [
    ['createRequire', 'require'],
    ['make', 'load'],
  ]) {
    const code =
      'import {createRequire as ' +
      factory +
      "} from 'node:module'; const " +
      load +
      '=' +
      factory +
      '(import.meta.url); ' +
      load +
      "('absent')"
    assert.deepEqual(check(code, { type: 'module' }), ['undeclared_dependency'])
  }
})
test('review: missing local alias target requires review', () => {
  const r = analyze(
    project("import '#alias'", { imports: { '#alias': './missing.js' } }),
    target,
  )
  assert.equal(r.findings[0]?.confidence, 'uncertain')
})
test('review: excluded local dependency yields incomplete coverage', (t) => {
  const dir = temp(t)
  for (const [path, value] of project("import './reports/util.js'").files)
    fs.writeFileSync(join(dir, path), value)
  fs.mkdirSync(join(dir, 'reports'))
  fs.writeFileSync(join(dir, 'reports/util.js'), '')
  const r = analyze(local(dir), target)
  assert.equal(r.findings[0]?.confidence, 'uncertain')
})
const httpSource = `import {createServer} from 'node:http'
const app=createServer((req,res)=>{
 if(req.method !== 'GET' || req.url !== '/ready'){return}
 res.writeHead(200).end(JSON.stringify({ready:true}))
})
app.listen(8080)`
const httpDocs = {
  'README.md':
    instructions +
    '\nGET http://localhost:8080/ready HTTP 200 `{"ready":true}`',
}
test('review: listen argument must match documented port', () => {
  assert.deepEqual(check(httpSource, {}, httpDocs), [])
  assert.deepEqual(check(httpSource.replace('8080', '9000'), {}, httpDocs), [
    'port_discrepancy',
  ])
})
test('review: shadowed JSON serializer cannot prove health', () => {
  assert.deepEqual(
    check("const JSON={stringify:()=> 'other'};" + httpSource, {}, httpDocs),
    ['health_unknown'],
  )
})
test('review: environment alias exposes only variable names', () => {
  const r = analyze(
    project('const vars=process.env; console.log(vars.API_KEY)'),
    target,
  )
  assert.deepEqual(r.contract.environment, ['API_KEY'])
  assert.equal(r.findings[0]?.code, 'environment_undocumented')
})
test('review: fallback cannot hide later direct reference', () => {
  assert.deepEqual(
    check('const a=process.env.KEY || ""; console.log(process.env.KEY)'),
    ['environment_undocumented'],
  )
})
const validateScan = new Ajv().compile(schema)
function scanReport() {
  const p = project("import 'absent'")
  return summarize(
    {
      ...analyze(p, target),
      source: {
        kind: 'local',
        directory: '.',
        paths: p.source.paths,
        omissions: [],
        digest: 'sha256:' + 'a'.repeat(64),
        sha: null,
      },
    },
    { target },
  )
}
test('review: schema rejects contradictory verdicts', () => {
  const report = scanReport()
  assert.ok(validateScan(report))
  for (const change of [
    { exitCode: 0 },
    { coverage: 'incomplete' },
    { highestSeverity: 'none' },
    { verdict: 'complete' },
    { reason: 'scan_complete' },
  ])
    assert.equal(validateScan({ ...report, ...change }), false)
})
test('review: schema rejects malformed evidence types', () => {
  const r = scanReport()
  for (const [obj, key] of [
    [r.source, 'directory'],
    [r.source, 'omissions'],
    [r.target, 'node'],
    [r.contract, 'commands'],
    [r.findings[0], 'endLine'],
    [r.findings[0], 'inference'],
  ]) {
    const old = obj[key]
    obj[key] = false
    assert.equal(validateScan(r), false, key)
    obj[key] = old
  }
})

test('review: generated application directory never resolves against root', () => {
  const r = analyze(
    project(
      '',
      { scripts: {} },
      {
        'README.md': instructions.replace(
          'npm ci',
          'generator /tmp/new && cd /tmp/new\nnpm ci',
        ),
      },
    ),
    target,
  )
  assert.equal(r.contract.directory, null)
  assert.ok(!r.findings.some((f) => f.code === 'script_missing'))
})
test('review: preserve resolved SHA on revision mismatch without fetching archive', async () => {
  const other = 'b'.repeat(40)
  let calls = 0
  await assert.rejects(
    remote(repo, sha, async () => {
      calls++
      return Response.json({ sha: other })
    }),
    /revision_mismatch/,
  )
  assert.equal(calls, 1)
})
test('review: complete GitHub reports require an immutable source', () => {
  const r = scanReport()
  r.source.kind = 'github'
  r.source.sha = sha
  assert.equal(validateScan(r), false)
})
test('review: a semver range suffix must not apply to unsupported prose', () => {
  assert.deepEqual(
    check('', {}, { 'README.md': instructions.replace('24', '22 or newer') }),
    [],
  )
})

test('review: incomplete acquisition retains provenance and gives a specific action', () => {
  const source = {
    kind: 'github',
    repository: 'test/demo',
    sha,
    digest: null,
    directory: '.',
    paths: [],
    omissions: [],
  }
  const r = summarize({ error: 'snapshot_limit', source }, { target })
  assert.ok(validateScan(r))
  assert.equal(r.findings[0].phase, 'acquisition')
  assert.match(r.findings[0].action, /smaller/)
  assert.equal(validateScan({ ...r, reason: 'unrelated' }), false)
})
test('review: incomplete results cannot omit the uncertainty evidence', () => {
  const r = scanReport()
  r.coverage = 'incomplete'
  r.reason = 'review_required'
  r.exitCode = 2
  r.verdict = 'incomplete'
  assert.equal(validateScan(r), false)
})
test('review: runtime conflict identifies the ranges to reconcile', () => {
  const r = analyze(
    project(
      '',
      { engines: { node: '24.1' } },
      { 'README.md': instructions.replace('24', '24.3') },
    ),
    target,
  )
  assert.match(r.findings[0].evidence, /24\.1/)
  assert.match(r.findings[0].evidence, /24\.3/)
})
test('review: HTTP listener with unknown binding cannot prove the documented loopback response', () => {
  assert.deepEqual(
    check(
      httpSource.replace('listen(8080)', "listen(8080, '192.0.2.1')"),
      {},
      httpDocs,
    ),
    ['health_unknown'],
  )
})

test('acceptance: ancestor symlink swap cannot redirect even the first read', (t) => {
  const dir = temp(t)
  const parent = join(dir, 'parent')
  const root = join(parent, 'project')
  const outside = join(dir, 'outside')
  fs.mkdirSync(root, { recursive: true })
  fs.mkdirSync(join(outside, 'project'), { recursive: true })
  fs.writeFileSync(join(outside, 'project', 'outside.js'), 'outside')
  const real = fs.realpathSync
  let swapped = false
  t.mock.method(fs, 'realpathSync', (path) => {
    const result = real(path)
    if (path === root && !swapped) {
      swapped = true
      fs.renameSync(parent, join(dir, 'old'))
      fs.symlinkSync(outside, parent)
    }
    return result
  })
  const read = t.mock.method(fs, 'readSync')
  assert.throws(() => local(root))
  assert.ok(swapped)
  assert.equal(read.mock.callCount(), 0)
})

for (const [expression, expected] of [
  ['18 - 24', 'match'],
  ['22 || >=24.1.0', 'match'],
  ['18 - 20 || ^24.3.0', 'match'],
  ['18 - 22 || >=25', 'conflict'],
  ['22 || >=', 'unknown'],
])
  test('acceptance: evaluate the full Node range ' + expression, () => {
    const p = project(
      '',
      {},
      { 'README.md': instructions.replace('24', expression) },
    )
    assert.equal(analyze(p, target).contract.requirements[0].result, expected)
  })

test('acceptance: CommonJS factory detects an undeclared package', () => {
  assert.deepEqual(
    check(
      "const {createRequire}=require('node:module'); const load=createRequire(__filename); load('missing-demo')",
    ),
    ['undeclared_dependency'],
  )
})
const created = "import {createRequire} from 'node:module'; const load="
test('acceptance: resolve from a relocated createRequire anchor', () => {
  const source =
    created +
    "createRequire(new URL('./lib/anchor.js', import.meta.url)); load('./helper.cjs')"
  assert.deepEqual(
    check(
      source,
      { type: 'module' },
      { 'lib/helper.cjs': "require('missing-demo')" },
    ),
    ['undeclared_dependency'],
  )
})
test('acceptance: unknown createRequire anchor requires review', () => {
  const result = analyze(
    project(created + "createRequire(dynamic); load('./missing')"),
    target,
  )
  assert.deepEqual(
    result.findings.map((f) => f.confidence),
    ['uncertain'],
  )
})
for (const ready of [true, false])
  test('acceptance: serializer replacement invalidates ready=' + ready, () => {
    const source =
      'JSON.stringify=()=>\'{"ready":' +
      !ready +
      "}';" +
      httpSource.replace('ready:true', 'ready:' + ready)
    assert.deepEqual(check(source, {}, httpDocs), ['health_unknown'])
  })

test('acceptance: reject a second tar after the end marker', async () => {
  const a = gunzipSync(await pack([['r/a', Buffer.alloc(2048)]]))
  const b = gunzipSync(await pack([['r/b', 'data']]))
  await assert.rejects(archive([gzipSync(Buffer.concat([a, b]))], sha))
})
test('acceptance: zero-filled file blocks are valid before another member', async () => {
  const data = await pack([
    ['r/a', Buffer.alloc(2048)],
    ['r/b', 'data'],
  ])
  assert.deepEqual((await archive([data], sha)).source.paths, ['a', 'b'])
})
for (const field of ['directory', 'commands'])
  test('acceptance: reject contradictory complete ' + field, () => {
    const report = scanReport()
    for (const findings of [report.findings, []]) {
      const r = summarize({ ...structuredClone(report), findings }, { target })
      assert.ok(validateScan(r))
      const [install] = r.contract.commands
      r.contract[field] = field === 'directory' ? null : [install, install]
      assert.equal(validateScan(r), false)
      assert.throws(() => summarize(r, { target }), /Inconsistent scan evidence/)
    }
  })
test('acceptance: acquisition reason must match the reported failure', () => {
  const r = summarize({ error: 'snapshot_limit' }, { target })
  assert.equal(validateScan({ ...r, reason: 'unsafe_snapshot' }), false)
})

test('acceptance: indirect serializer writes in reachable sources require review', () => {
  const source = "import './init.js';" + httpSource
  for (const init of [
    "const codec = JSON; codec.stringify = () => 'changed'",
    "globalThis.JSON['stringify'] = () => 'changed'",
    "Object.defineProperty(JSON,'stringify',{value:null})",
  ])
    assert.deepEqual(check(source, {}, { ...httpDocs, 'init.js': init }), [
      'health_unknown',
    ])
})
test('acceptance: mutable CommonJS factory binding requires review', () => {
  const result = analyze(
    project(
      "let {createRequire: make}=require('module'); const load=make(__filename); load('missing-demo')",
    ),
    target,
  )
  assert.deepEqual(
    result.findings.map((f) => f.confidence),
    ['uncertain'],
  )
})
test('acceptance: a late ancestor change invalidates the snapshot', (t) => {
  const dir = temp(t)
  const parent = join(dir, 'parent')
  const root = join(parent, 'project')
  fs.mkdirSync(root, { recursive: true })
  fs.writeFileSync(join(root, 'inside.js'), 'inside')
  let visits = 0
  const open = fs.opendirSync
  t.mock.method(fs, 'opendirSync', (path) => {
    const handle = open(path)
    if (++visits === 2) {
      fs.renameSync(parent, join(dir, 'old'))
      fs.mkdirSync(root, { recursive: true })
    }
    return handle
  })
  assert.throws(() => local(root), /snapshot_changed/)
  assert.equal(visits, 2)
})

test('module format follows the extension even against the package default', () => {
  for (const [entry, type, program] of [
    ['main.cjs', 'module', "module.exports = require('node:fs')"],
    ['main.mjs', 'commonjs', "import 'node:fs'; await Promise.resolve()"],
    ['main.js', 'commonjs', "require('node:fs'); import('node:path')"],
    [
      'main.js',
      'module',
      "import {createRequire} from 'node:module'; const require=createRequire(import.meta.url); require('node:fs')",
    ],
  ])
    assert.deepEqual(
      check(
        '',
        { type, scripts: { start: 'node ' + entry } },
        { [entry]: program },
      ),
      [],
    )
})
test('ambiguous JavaScript uses syntax detection without treating import() as ESM', () => {
  assert.deepEqual(check("import('node:path'); require('node:fs')"), [])
  assert.deepEqual(check("export const x = 1; require('node:fs')"), [
    'unsupported_import',
  ])
  assert.deepEqual(check("const module = {}; require('node:fs')"), [
    'unsupported_import',
  ])
  assert.deepEqual(
    check("import 'node:path'; const require = () => 1; require('local')"),
    [],
  )
})
test('ES module wrapper globals and incompatible transitive formats require review', () => {
  for (const source of [
    'module.exports = {}',
    'exports.x = 1',
    'console.log(__dirname)',
    'require.resolve("node:fs")',
    'return 1',
  ]) {
    const p = project(
      "import './other.js'",
      { type: 'module' },
      { 'other.js': source },
    )
    const result = analyze(p, target)
    assert.ok(
      result.findings.some(
        (f) => f.path === 'other.js' && f.confidence === 'uncertain',
      ),
      source,
    )
  }
  assert.deepEqual(
    check("if (typeof require !== 'undefined') {}", { type: 'module' }),
    [],
  )
})
test('CommonJS require accepts synchronous ESM but cannot load a graph with top-level await', () => {
  for (const [program, expected] of [
    ['export const x = async () => await Promise.resolve()', []],
    ['await Promise.resolve()', ['unsupported_import']],
  ])
    assert.deepEqual(
      check(
        "require('./bridge.mjs')",
        {},
        {
          'bridge.mjs': "import './leaf.mjs'",
          'leaf.mjs': program,
        },
      ),
      expected,
    )
})
test('directory resolution defers a nested package main instead of claiming its absence', () => {
  const result = analyze(
    project(
      "require('./lib')",
      {},
      {
        'lib/package.json': '{"main":"custom.js"}',
        'lib/custom.js': 'module.exports = {}',
      },
    ),
    target,
  )
  assert.ok(result.findings.length > 0)
  assert.ok(result.findings.every((f) => f.confidence === 'uncertain'))
})

test('a target without guaranteed syntax detection needs review for implicit ESM', () => {
  for (const node of ['18', '22', null])
    assert.ok(
      analyze(project("import 'node:fs'"), { ...target, node }).findings.some(
        (f) => f.confidence === 'uncertain',
      ),
    )
  assert.deepEqual(check("import 'node:fs'"), [])
})
test('only genuine version declarations survive command and lockfile examples', () => {
  const sample = project(
    '',
    {},
    {
      'README.md': [
        'Use `Node.js 22` and `npm 10`.',
        'Reads npm v2 and v3 lockfiles.',
        'Also accepts npm 2/3 locks and npm v3 package-lock.json files.',
        'Example: `tool --target-node 19 --target-npm 8`.',
        '~~~sh',
        'echo Node 20 npm 9',
        'npm ci',
        'npm start',
        '~~~',
      ].join('\n'),
    },
  )
  const result = analyze(sample, target)
  assert.deepEqual(
    result.contract.requirements.map((r) => [r.tool, r.line, r.result]),
    [
      ['node', 1, 'conflict'],
      ['npm', 1, 'conflict'],
    ],
  )
  assert.deepEqual(
    result.findings
      .filter((f) => f.confidence === 'confirmed')
      .map((f) => f.code),
    ['node_conflict', 'npm_conflict'],
  )
})
test('JSON resolution distinguishes import, dynamic import and createRequire', () => {
  for (const program of [
    "import data from './value.json?raw#x' with {type:'json'}",
    "export {default as value} from './value.json' with {type:'json'}",
    "import('./value.json', {with:{type:'json'}})",
    "import {createRequire} from 'module'; const load=createRequire(import.meta.url); load('./value')",
  ])
    assert.deepEqual(check(program, {}, { 'value.json': 'false' }), [], program)
})
test('wrong JSON attributes, named exports and bad bytes cannot complete', () => {
  for (const [program, json] of [
    ["import './x.json' with {type:'js'}", '{}'],
    ["import {x} from './x.json' with {type:'json'}", '{"x":1}'],
    ["import('./x.json', options)", '{}'],
    ["import('./x.json')", '[]'],
    ["import './x.json' with {type:'json'}", '{'],
  ]) {
    const { findings } = analyze(
      project(program, {}, { 'x.json': json }),
      target,
    )
    assert.equal(findings.length, 1, program)
    assert.equal(findings[0].confidence, 'uncertain')
    assert.equal(findings[0].path, json === '{' ? 'x.json' : 'app.js')
  }
})
test('ESM does not search a directory and CommonJS respects file and index precedence', () => {
  const extra = {
    'sub/index.json': 'malformed',
    'sub/index.js': 'module.exports = {}',
  }
  assert.deepEqual(check("import './sub'", {}, extra), ['local_import_missing'])
  assert.deepEqual(check("require('./sub/')", {}, extra), [])
  assert.deepEqual(
    check("require('./sub')", {}, { ...extra, 'sub.json': '[' }),
    ['invalid_json'],
  )
  assert.deepEqual(check("require('./sub')", {}, { 'sub/index.json': '[' }), [
    'invalid_json',
  ])
})
