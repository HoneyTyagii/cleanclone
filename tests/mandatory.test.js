import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'

for (const [name, body] of [
  ['skip', "test.skip('missing',()=>{})"],
  ['todo', "test.todo('later')"],
  ['empty', ''],
  ['interrupted', "test('truncated',()=>process.exit(0))"],
]) {
  test('mandatory reporter rejects ' + name + ' alongside a pass', (t) => {
    const dir = fs.mkdtempSync(join(tmpdir(), 'cc-mandatory-'))
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
    const good = join(dir, 'good.mjs')
    const bad = join(dir, 'bad.mjs')
    fs.writeFileSync(good, "import test from 'node:test'\ntest('real',()=>{})")
    fs.writeFileSync(bad, "import test from 'node:test'\n" + body)
    const reporter = './tools/mandatory.mjs'
    const run = (...files) =>
      spawnSync(
        process.execPath,
        ['--test', '--test-reporter=' + reporter, ...files],
        {
          encoding: 'utf8',
          env: { ...process.env, NODE_TEST_CONTEXT: undefined },
        },
      )
    assert.equal(run(good).status, 0)
    assert.equal(run(good, bad).status, 1)
  })
}
