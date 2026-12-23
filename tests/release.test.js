import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { page } from '../src/dashboard/render.js'

test('standalone reports retain the licenses of bundled dependencies', async () => {
  const html = await page({})
  for (const name of ['@noble/hashes', 'ajv', 'fast-deep-equal']) {
    const license = fs.readFileSync('node_modules/' + name + '/LICENSE', 'utf8')
    assert.ok(html.includes(license.trim()), name)
  }
})

test('source distribution includes the lock, CLI and recordings and excludes unrelated files', (t) => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'cc-release-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const build = (name) => {
    const output = join(dir, name)
    execFileSync('bash', ['tools/release.sh', output])
    execFileSync('sha256sum', ['-c', 'SHA256SUMS'], { cwd: output })
    return fs.readFileSync(join(output, 'SHA256SUMS'), 'utf8')
  }
  assert.equal(build('first'), build('second'))
  const files = execFileSync('tar', ['-tzf', join(dir, 'first/cleanclone-source.tar.gz')], {
    encoding: 'utf8',
  }).trim().split('\n')
  assert.ok(files.includes('cleanclone/package-lock.json'))
  assert.ok(files.includes('cleanclone/src/cli.js'))
  assert.equal(files.filter((p) => p.startsWith('cleanclone/demo/')).length, 5)
  assert.equal(files.filter((p) => p.startsWith('cleanclone/examples/')).length, 19)
  for (const file of files) {
    assert.match(file, /^cleanclone\//)
    assert.doesNotMatch(file, /(?:^|\/)(?:\.git\/|node_modules\/|dist\/|\.env|\.\.\/)|evidence\.md|\.(?:zip|log)$/i)
  }
})

test('the extracted CLI renders a report from a directory with spaces', (t) => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'cc preview '))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.symlinkSync(join(process.cwd(), 'node_modules'), join(dir, 'node_modules'))
  for (const file of ['src', 'package.json', 'THIRD_PARTY_NOTICES.md']) {
    fs.cpSync(file, join(dir, file), { recursive: true })
  }
  fs.copyFileSync('demo/stale-script.json', join(dir, 'input.json'))
  execFileSync(process.execPath, ['src/cli.js', 'report', 'input.json'], {
    cwd: dir,
    stdio: 'pipe',
  })
  assert.match(fs.readFileSync(join(dir, 'input.html'), 'utf8'), /repair_verified/)
})
