import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buffer } from 'node:stream/consumers'
import test from 'node:test'
import { gzipSync } from 'node:zlib'
import tar from 'tar-stream'
import { summarize } from '../src/scan/index.js'
import { download } from '../tools/monitor.mjs'
import { classify, snapshots } from '../tools/smoke.mjs'
import {
  checkInventory,
  extractChecked,
  checkAssets,
} from '../tools/verify-release.mjs'

const html = { headers: { 'content-type': 'text/html' } }
test('production check pins HTTPS and rejects a redirect without following it', async () => {
  let calls = 0
  await assert.rejects(
    download(async (url, options) => {
      calls++
      assert.equal(url, 'https://cleanclone.vercel.app/')
      assert.equal(options.redirect, 'manual')
      return Response.redirect('https://example.org/')
    }),
    /302/,
  )
  assert.equal(calls, 1)
})

test('availability failures stop after one retry', async () => {
  let calls = 0
  await assert.rejects(
    download(
      async () => {
        if (++calls === 1) throw Error('offline')
        return new Response(null, { status: 503 })
      },
      async () => {},
    ),
    /Availability failure/,
  )
  assert.equal(calls, 2)
})

test('HTTP 200 with a plausible replacement dashboard fails before browser launch', async () => {
  await assert.rejects(
    download(async () => new Response('<title>CleanClone</title>', html)),
    /Production drift/,
  )
})

test('oversized and non-HTML production responses fail closed', async () => {
  await assert.rejects(
    download(async () => new Response('x'.repeat(1048577), html)),
    /exceeds/,
  )
  await assert.rejects(
    download(async () => new Response('text')),
    /content type/,
  )
})

const options = {
  github: true,
  target: { node: '24', npm: '11', os: 'linux', arch: 'x64' },
}
test('static gate separates GitHub failures and timeouts from analysis changes', () => {
  const failure = (error) =>
    classify(snapshots[0], { report: summarize({ error }, options), code: 2 })
  assert.match(failure('github_access_or_rate_limit'), /GitHub/)
  assert.match(failure('github_download_failed'), /GitHub/)
  assert.equal(failure('scan_timeout'), 'scan timeout')
})

function cleanScan() {
  const expected = snapshots[1]
  const { repository, sha, digest } = expected
  const source = {
    kind: 'github',
    repository,
    sha,
    digest,
    paths: [
      '.dockerignore',
      'Dockerfile',
      'README.md',
      'index.js',
      'package-lock.json',
      'package.json',
    ],
    directory: '.',
    omissions: [],
  }
  const contract = {
    commands: [
      { name: 'install', phase: 'install', line: 8 },
      { name: 'start', phase: 'launch', line: 9 },
    ],
    directory: '.',
    requirements: [],
    launch: 'explicit',
    entry: 'index.js',
    environment: ['PORT'],
    defaultPort: 3000,
  }
  return summarize({ source, contract }, structuredClone(options))
}

test('static gate requires snapshot identity, expected diagnostics and zero execution', () => {
  const expected = snapshots[1]
  const report = cleanScan()
  const result = { report, code: 0 }
  assert.equal(classify(expected, result), 'matched')
  assert.equal(
    classify({ ...expected, warnings: ['lock_missing'] }, result),
    'classification regression',
  )
  assert.equal(
    classify({ ...expected, digest: snapshots[0].digest }, result),
    'snapshot mismatch',
  )
  assert.equal(
    classify({ ...expected, sha: snapshots[0].sha }, result),
    'snapshot mismatch',
  )
  assert.equal(classify(expected, { ...result, code: 2 }), 'invalid evidence')
  report.runs.push({})
  assert.equal(classify(expected, result), 'invalid evidence')
})

test('release inventory rejects missing assets and sensitive entries even if listed', () => {
  const required = [
    'package.json',
    'package-lock.json',
    'src/cli.js',
    'THIRD_PARTY_NOTICES.md',
  ]
  checkInventory(required, required)
  assert.throws(() => checkInventory([], []))
  assert.throws(() => checkInventory(required, [...required, 'README.md']))
  for (const name of [
    'docs/evidence.md',
    'src/.env',
    'tools/credentials.json',
    'docs/private/key.txt',
    'docs/../test.md',
  ]) {
    assert.throws(() =>
      checkInventory([...required, name], [...required, name]),
    )
  }
})

function temporary(t) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'cc-artifact-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('checksum gate rejects a forged checksum list and extra files', (t) => {
  const dir = temporary(t)
  for (const name of ['index.html', 'cleanclone-source.tar.gz', 'SHA256SUMS'])
    fs.writeFileSync(join(dir, name), 'wrong')
  assert.throws(() => checkAssets(dir), /Invalid release checksums/)
  fs.writeFileSync(join(dir, '.env'), '')
  assert.throws(() => checkAssets(dir))
})

test('archive inspection refuses links, unexpected paths and changed bytes before writing', async (t) => {
  const dest = temporary(t)
  for (const entry of [
    { name: 'cleanclone/README.md', type: 'symlink', linkname: '../outside' },
    { name: '../outside' },
    { name: 'cleanclone/README.md' },
  ]) {
    const pack = tar.pack()
    pack.entry(entry, entry.type ? '' : 'replacement')
    pack.finalize()
    await assert.rejects(
      extractChecked(gzipSync(await buffer(pack)), ['README.md'], dest),
    )
    assert.deepEqual(fs.readdirSync(dest), [])
  }
})

for (const [field, value] of Object.entries({
  node: '18',
  npm: '9',
  os: 'darwin',
  arch: 'arm64',
})) {
  test('static gate rejects a changed default ' + field + ' target', () => {
    const report = cleanScan()
    report.target[field] = value
    assert.equal(
      classify(snapshots[1], { report, code: 0 }),
      'target regression',
    )
  })
}

test('static gate rejects npm_config omissions even without an excluded_config diagnostic', () => {
  const report = cleanScan()
  report.source.omissions.push('npm_config')
  assert.equal(classify(snapshots[1], { report, code: 0 }), 'snapshot mismatch')
})

test('static gate requires the full inventory, without duplicates or unexpected files', () => {
  for (const change of [
    (paths) => paths.pop(),
    (paths) => paths.push(paths[0]),
    (paths) => paths.push('extra.js'),
  ]) {
    const report = cleanScan()
    change(report.source.paths)
    assert.equal(
      classify(snapshots[1], { report, code: 0 }),
      'snapshot mismatch',
    )
  }
})

test('static gate rejects clean reports with missing launch evidence', () => {
  const report = cleanScan()
  report.contract.commands.pop()
  assert.equal(classify(snapshots[1], { report, code: 0 }), 'invalid evidence')
})

test('valid but changed launch line is an analysis regression', () => {
  const report = cleanScan()
  report.contract.commands[1].line++
  assert.equal(
    classify(snapshots[1], { report, code: 0 }),
    'classification regression',
  )
})

test('an unavailable snapshot cannot be compared to the approved snapshot', () => {
  const report = summarize({ error: 'acquisition_failed' }, options)
  assert.equal(
    classify(snapshots[1], { report, code: 2 }),
    'acquisition failure',
  )
})

for (const [code, expected] of [
  ['ENOTFOUND', 'DNS failure'],
  ['EAI_AGAIN', 'DNS failure'],
  ['ETIMEDOUT', 'scan timeout'],
]) {
  test(
    'CLI distinguishes ' +
      code +
      ' after resolution and retains the pinned SHA',
    (t) => {
      const dir = temporary(t)
      const file = join(dir, 'offline.mjs')
      const { repository, sha } = snapshots[1]
      fs.writeFileSync(
        file,
        `
      globalThis.fetch=async url=>{
        if(url.includes('/commits/')) return Response.json({sha:'${sha}'})
        throw new TypeError('fetch failed',{cause:Object.assign(new Error('private network details'),{code:'${code}'})})
      }`,
      )
      const scan = spawnSync(
        process.execPath,
        [
          '--import',
          file,
          'src/cli.js',
          'scan',
          'https://github.com/' + repository,
          '--ref',
          sha,
          '--out',
          join(dir, 'output'),
          '--json',
        ],
        { encoding: 'utf8', timeout: 10000 },
      )
      assert.equal(scan.status, 2, scan.stderr)
      assert.doesNotMatch(scan.stdout, /private network details/)
      const report = JSON.parse(scan.stdout)
      assert.equal(report.source.sha, sha)
      assert.equal(report.source.digest, null)
      assert.equal(
        classify(snapshots[1], { report, code: scan.status }),
        expected,
      )
    },
  )
}
