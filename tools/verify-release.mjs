import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { buffer } from 'node:stream/consumers'
import { gunzipSync } from 'node:zlib'
import tar from 'tar-stream'
import { status } from './status.mjs'

const archive = 'cleanclone-source.tar.gz'
const assets = [archive, 'index.html']
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')

export function checkAssets(dir) {
  assert.deepEqual(fs.readdirSync(dir).sort(), ['SHA256SUMS', ...assets])
  const read = (file) => {
    const path = join(dir, file)
    assert.ok(fs.lstatSync(path).isFile(), 'Expected regular release assets')
    return fs.readFileSync(path)
  }
  const sums = assets
    .map((file) => hash(read(file)) + '  ' + file + '\n')
    .join('')
  assert.equal(read('SHA256SUMS').toString(), sums, 'Invalid release checksums')
  return sums
}

export function checkInventory(files, checkout) {
  for (const required of [
    'package.json',
    'package-lock.json',
    'src/cli.js',
    'THIRD_PARTY_NOTICES.md',
  ]) {
    assert.ok(files.includes(required), 'Missing required asset: ' + required)
  }
  assert.deepEqual(
    files,
    checkout,
    'Reconcile the reviewed inventory with the checkout',
  )
  for (const file of files) {
    assert.match(
      file,
      /^(?:\.gitignore|\.github\/(?:workflows\/)?[\w-]+\.yml|[\w-]+\.md|package(?:-lock)?\.json|(?:demo|docs|examples|src|tests|tools)\/[\w./-]+\.(?:[cm]?js|md|txt|css|png|json|sh))$/,
    )
    assert.doesNotMatch(file, /\/\.|node_modules\/|^docs\/evidence\./i)
    assert.doesNotMatch(
      file,
      /(?:^|[\/_.-])(?:private|secrets?|credentials?|tokens?|grants?|journal|auth|passwords?|env|keys?)(?:[\/_.-]|$)/i,
    )
  }
}

// Write only regular, reviewed entries, never unpack links or use archive paths as destinations.
export async function extractChecked(bytes, files, dest) {
  const stream = tar.extract()
  stream.end(gunzipSync(bytes, { maxOutputLength: 16 * 1024 * 1024 }))
  let count = 0
  for await (const entry of stream) {
    const name = files[count++]
    assert.ok(
      name && entry.header.name === 'cleanclone/' + name,
      'Unexpected archive member',
    )
    assert.equal(entry.header.type, 'file')
    assert.ok(fs.lstatSync(name).isFile())
    const content = await buffer(entry)
    assert.ok(content.equals(fs.readFileSync(name)), 'Source content differs')
    const out = join(dest, name)
    fs.mkdirSync(dirname(out), { recursive: true })
    fs.writeFileSync(out, content, {
      flag: 'wx',
      mode: entry.header.mode & 0o777,
    })
  }
  assert.equal(count, files.length, 'Missing archive member')
}

if (import.meta.main) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'cleanclone-rehearsal-'))
  try {
    const files = fs
      .readFileSync('tools/release-files.txt', 'utf8')
      .trimEnd()
      .split('\n')
    const checkout = execFileSync(
      'git',
      ['ls-files', '--cached', '--others', '--exclude-standard'],
      {
        encoding: 'utf8',
      },
    )
      .trimEnd()
      .split('\n')
      .sort()
    checkInventory(files, checkout)
    const first = join(dir, 'first')
    const second = join(dir, 'second')
    const source = join(dir, 'source')
    const run = (cmd, args, cwd = process.cwd()) =>
      execFileSync(cmd, args, { cwd, timeout: 120000, encoding: 'utf8' })
    run('bash', ['tools/release.sh', first])
    const sums = checkAssets(first)
    await extractChecked(fs.readFileSync(join(first, archive)), files, source)
    status(`Checked ${files.length} source entries and both SHA-256 checksums.`)
    run(
      'npm',
      [
        'ci',
        '--ignore-scripts',
        '--no-audit',
        '--no-fund',
        '--fetch-retries=1',
        '--cache',
        join(dir, 'cache'),
      ],
      source,
    )
    const scan = JSON.parse(
      run(
        process.execPath,
        [
          'src/cli.js',
          'scan',
          'examples/already-correct',
          '--out',
          join(dir, 'scan'),
          '--json',
        ],
        source,
      ),
    )
    assert.equal(scan.reason, 'scan_complete')
    assert.equal(scan.source.paths.length, 4)
    assert.deepEqual(scan.runs, [])
    run('bash', ['tools/release.sh', second], source)
    assert.equal(checkAssets(second), sums, 'Rebuild differs')
    status(
      'Fresh install and CLI scan passed. Source archive and HTML reproduced.',
    )
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
