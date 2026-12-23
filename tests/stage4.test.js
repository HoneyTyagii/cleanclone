// End-to-end static regressions from Stage 4. Inputs are never executed.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { parseReport } from '../src/dashboard/data.js'
import { validators } from '../src/dashboard/render.js'

const instructions = '# Service\n\nUse Node.js 24 and npm 11.\n\n```sh\nnpm ci\nnpm start\n```\n'
function scan(t, entry, program, extras = {}, readme = instructions, type) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'cc-stage4-gap-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const project = join(dir, 'project')
  const root = { name: 'cc-stage4-module', version: '3.2.1' }
  const files = {
    'package.json': JSON.stringify({
      ...root,
      ...(type ? { type } : {}),
      scripts: { start: 'node ' + entry },
    }),
    'package-lock.json': JSON.stringify({
      ...root,
      lockfileVersion: 3,
      requires: true,
      packages: { '': root },
    }),
    'README.md': readme,
    [entry]: program,
    ...extras,
  }
  for (const [path, bytes] of Object.entries(files)) {
    const file = join(project, path)
    fs.mkdirSync(dirname(file), { recursive: true })
    fs.writeFileSync(file, bytes)
  }
  const child = spawnSync(
    process.execPath,
    ['src/cli.js', 'scan', project, '--json', '--out', join(dir, 'result')],
    { encoding: 'utf8', timeout: 40000 },
  )
  assert.equal(child.signal, null)
  const report = JSON.parse(child.stdout)
  assert.equal(child.status, report.exitCode)
  assert.deepEqual(report.runs, [])
  return { report, file: join(project, entry) }
}

for (const [entry, type] of [['app.cjs', undefined], ['app.js', 'commonjs']]) {
  test('explicit CommonJS entry with static import must not be reported complete: ' + entry, (t) => {
    const { report, file } = scan(t, entry, "import fs from 'node:fs'\n", {}, instructions, type)
    // Node's syntax checker does not execute the program.
    assert.notEqual(spawnSync(process.execPath, ['--check', file]).status, 0)
    assert.ok([1, 2].includes(report.exitCode), JSON.stringify(report.findings))
  })
}
for (const [entry, type] of [['app.mjs', undefined], ['app.js', 'module']]) {
  test('unbound require in explicit ES module must not be reported complete: ' + entry, (t) => {
    const { report } = scan(t, entry, "const fs = require('node:fs')\n", {}, instructions, type)
    assert.ok([1, 2].includes(report.exitCode), JSON.stringify(report.findings))
  })
}
test('ES module import of JSON without required attribute needs review', (t) => {
  const { report } = scan(t, 'app.mjs', "import data from './settings.json'\n", {
    'settings.json': '{}',
  })
  assert.ok([1, 2].includes(report.exitCode), JSON.stringify(report.findings))
})
test('malformed JSON reached by literal CommonJS require needs review', (t) => {
  const { report } = scan(t, 'app.cjs', "const data = require('./settings.json')\n", {
    'settings.json': '{broken',
  })
  assert.ok([1, 2].includes(report.exitCode), JSON.stringify(report.findings))
})
test('CommonJS directory index.json fallback resolves a local module', (t) => {
  const { report, file } = scan(t, 'app.cjs', "const data = require('./settings')\n", {
    'settings/index.json': '{}',
  })
  // Resolve only. This neither loads nor executes the synthetic module.
  assert.equal(createRequire(file).resolve('./settings'), join(dirname(file), 'settings/index.json'))
  assert.equal(report.findings.some(f => f.code === 'local_import_missing'), false)
  assert.equal(report.exitCode, 0)
})
test('a CLI target example must not become a confirmed Node requirement', (t) => {
  const { report } = scan(t, 'app.mjs', "import fs from 'node:fs'\n", {}, instructions +
    '\nTo scan another project against an older target, use\n\n```sh\nnode src/cli.js scan ./other --target-node 22 --target-npm 11\n```\n')
  assert.equal(report.findings.some(f => f.code === 'node_conflict'), false)
})
test('npm v2/v3 lockfile format discussion must not become an npm runtime requirement', (t) => {
  const { report } = scan(t, 'app.mjs', "import fs from 'node:fs'\n", {}, instructions +
    '\nThe tool supports npm v2/v3 locks.\n')
  assert.equal(report.findings.some(f => f.code === 'npm_conflict'), false)
})
test('scan report projection preserves supported boolean response fields', (t) => {
  const program = `import {createServer} from 'node:http'
const app=createServer((req,res)=>{
  if(req.method !== 'GET' || req.url !== '/health'){res.writeHead(404).end();return}
  res.writeHead(200).end(JSON.stringify({ready:true,db:false}))
})
app.listen(3210,'127.0.0.1')
`
  const { report } = scan(t, 'app.mjs', program, {}, instructions +
    '\nCheck `GET http://127.0.0.1:3210/health`. Expect HTTP 200 and `{"ready":true,"db":false}`.\n')
  assert.equal(report.exitCode, 0)
  assert.deepEqual(report.contract.expected, { ready: true, db: false })
  assert.deepEqual(
    parseReport(JSON.stringify(report), validators).contract.expected,
    report.contract.expected,
  )
})
