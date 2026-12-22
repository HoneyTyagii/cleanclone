import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { validators } from '../src/dashboard/render.js'

const sha = '7fd1a60b01f91b314f59955a4e4d4e80d8edf11d'
const dir = fs.mkdtempSync(join(tmpdir(), 'cc-smoke-'))
try {
  const result = spawnSync(
    process.execPath,
    [
      'src/cli.js',
      'scan',
      'https://github.com/octocat/Hello-World',
      '--ref',
      sha,
      '--out',
      join(dir, 'scan'),
      '--json',
    ],
    { timeout: 60000 },
  )
  assert.equal(result.status, 2)
  const r = JSON.parse(result.stdout)
  assert.ok(validators.scan(r))
  assert.equal(r.source.repository, 'octocat/Hello-World')
  assert.equal(r.source.sha, sha)
  assert.equal(
    r.source.digest,
    'sha256:8a8e6f7c70fec7931941c5872de652d2a58bd43aa370129a220c7a8dff60c02e',
  )
  assert.deepEqual(r.source.paths, ['README'])
  assert.equal(r.verdict, 'incomplete')
  assert.equal(r.reason, 'review_required')
  assert.deepEqual(r.runs, [])
  console.log(
    'Pinned GitHub snapshot acquired. Expected incomplete static analysis, zero runs.',
  )
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
}
