import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const url = pathToFileURL('dist/index.html').href
const dir = fs.mkdtempSync(join(tmpdir(), 'cleanclone-browser-'))
const browser = await chromium.launch(
  fs.existsSync('/usr/bin/google-chrome') ? { channel: 'chrome' } : {},
)
const errors = []
test.after(async () => {
  await browser.close()
  fs.rmSync(dir, { recursive: true, force: true })
  assert.deepEqual(errors, [])
})
async function open(t, width = 1440, height = 960) {
  const p = await browser.newPage({
    viewport: { width, height },
    offline: true,
  })
  t.after(() => p.close())
  p.setDefaultTimeout(3000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push('network request')
  })
  await p.goto(url)
  return p
}
for (const [width, height] of [
  [1440, 960],
  [768, 1024],
  [390, 844],
]) {
  test('offline layout and navigation at ' + width, async (t) => {
    const p = await open(t, width, height)
    await p.keyboard.press('Tab')
    assert.equal(await p.evaluate(() => document.activeElement.id), 'theme')
    await p.keyboard.press('Enter')
    assert.equal(await p.locator('body').getAttribute('class'), 'light')
    await p.click('#theme')
    for (let i = 0; i < 5; i++) {
      await p.selectOption('#fixture', String(i))
      for (let tab = 0; tab < 4; tab++) {
        await p.click('nav [data-tab="' + tab + '"]')
        assert.equal(
          await p.evaluate(() => document.documentElement.scrollWidth),
          width,
        )
      }
    }
    await p.selectOption('#fixture', '0')
    await p.click('.flow button:nth-of-type(2)')
    assert.match(await p.innerText('details[open]'), /HTTP 200/)
    await p.click('aside summary')
    assert.match(await p.innerText('aside'), /sha256:/)
    await p.click('nav [data-tab="0"]')
    await p.click('.link[data-tab="2"]')
    await p.click('article summary')
    assert.match(await p.innerText('pre'), /npm run dev/)
    await p.click('#tour')
    await p.click('#close')
    await p.click('#tour')
    for (const label of [
      'Original baseline',
      'Proposed repair',
      'Repair run 1',
      'Repair run 2',
      'Final verdict',
    ]) {
      assert.equal(await p.innerText('#guide'), label)
      await p.click('#next')
    }
    assert.equal(await p.locator('dialog').isVisible(), false)
  })
}
test('diagnostic filters and local import fail closed', async (t) => {
  const p = await open(t)
  await p.selectOption('#fixture', '4')
  await p.click('.link[data-tab="1"]')
  await p.selectOption('#severity', 'blocker')
  await p.selectOption('#confidence', 'confirmed')
  await p.selectOption('#phase', 'launch')
  assert.equal(await p.locator('article details').count(), 1)
  await p.fill('#search', 'unmatched')
  assert.match(await p.innerText('#results'), /No matching/)
  await p.fill('#search', 'dev')
  assert.match(await p.innerText('#results'), /README.md:7/)
  const upload = (buffer) =>
    p.setInputFiles('#file', {
      name: 'input.json',
      mimeType: 'application/json',
      buffer,
    })
  for (const bad of [
    Buffer.from('{'),
    Buffer.alloc(2097153),
    Buffer.from('{}'),
  ]) {
    await upload(bad)
    await p.waitForSelector('#error:not(:empty)')
    assert.equal(await p.innerText('h1'), 'bad-health')
  }
  const report = JSON.parse(fs.readFileSync('demo/stale-script.json'))
  report.findings[0].evidence = '</script><img>'
  const chooser = p.waitForEvent('filechooser')
  await p.click('#import')
  await (
    await chooser
  ).setFiles({
    name: 'test.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(report)),
  })
  await p.waitForSelector('text=Imported report')
  assert.equal(await p.locator('img').count(), 0)
  assert.match(await p.innerText('article'), /<img/)
  await p.click('#export')
  await p.keyboard.press('Escape')
  assert.equal(await p.isVisible('#menu'), false)
  for (const type of ['json', 'html']) {
    await p.click('#export')
    const [file] = await Promise.all([
      p.waitForEvent('download'),
      p.click('[data-file="' + type + '"]'),
    ])
    const path = join(dir, file.suggestedFilename())
    await file.saveAs(path)
    const content = fs.readFileSync(path, 'utf8')
    assert.ok(!content.includes('cc-missing-lock'))
    if (type === 'json') assert.equal(JSON.parse(content).verdict, 'verified')
    else {
      await p.goto(pathToFileURL(path).href)
      await p.waitForSelector('h1')
      assert.equal(await p.locator('img').count(), 0)
      await p.click('.link[data-tab="3"]')
      assert.equal(await p.locator('article details').count(), 3)
    }
  }
})
test('standalone scan and doctor reports work with and without scripts', async (t) => {
  const p = await open(t)
  for (const args of [
    ['scan', 'examples/stale-script', '--json'],
    ['doctor', '--unknown'],
  ]) {
    const file = join(dir, args[0] + '.json')
    const result = spawnSync(process.execPath, ['src/cli.js', ...args])
    fs.writeFileSync(file, result.stdout)
    assert.equal(
      spawnSync(process.execPath, ['src/cli.js', 'report', file]).status,
      0,
    )
    const location = pathToFileURL(file.replace('.json', '.html')).href
    await p.goto(location)
    await p.waitForSelector('h1')
    assert.match(await p.innerText('h1'), /Repository scan|Environment check/)
    const plain = await browser.newPage({
      javaScriptEnabled: false,
      offline: true,
    })
    await plain.goto(location)
    assert.ok((await plain.innerText('body')).includes('exit ' + result.status))
    await plain.close()
  }
})

test('review: 320px reflow', async (t) => {
  const p = await open(t, 320, 700)
  for (let theme = 0; theme < 2; theme++) {
    for (let i = 0; i < 5; i++) {
      await p.selectOption('#fixture', String(i))
      for (let j = 0; j < 4; j++) {
        await p.click('nav [data-tab="' + j + '"]')
        assert.equal(
          await p.evaluate(() => document.documentElement.scrollWidth),
          320,
        )
      }
    }
    await p.click('#theme')
  }
})
test('review: mobile new file uses full width', async (t) => {
  const p = await open(t, 390, 844)
  await p.selectOption('#fixture', '2')
  assert.equal(await p.locator('.split>div:first-child').isVisible(), false)
  assert.match(await p.innerText('article'), /New file/)
})
test('review: visible labels and filter reset', async (t) => {
  const p = await open(t)
  await p.selectOption('#fixture', '4')
  await p.click('nav [data-tab="1"]')
  await p.fill('#search', 'script missing')
  assert.equal(await p.locator('article details').count(), 1)
  await p.click('#clear')
  assert.equal(await p.locator('article details').count(), 2)
})
test('review: escape restores export focus', async (t) => {
  const p = await open(t)
  await p.click('#export')
  await p.keyboard.press('Tab')
  await p.keyboard.press('Escape')
  assert.equal(await p.evaluate(() => document.activeElement.id), 'export')
})
test('review: accessible pending import', async (t) => {
  const p = await open(t)
  await p.evaluate(() => {
    const read = File.prototype.arrayBuffer
    File.prototype.arrayBuffer = async function () {
      await new Promise((r) => setTimeout(r, 1500))
      return read.call(this)
    }
  })
  await p.setInputFiles('#file', 'demo/bad-health.json')
  assert.ok(await p.isDisabled('#export'))
  assert.match(await p.innerText('[role=status]'), /Reading/)
  await p.waitForSelector('text=Imported report')
  assert.ok(await p.isEnabled('#export'))
})
test('review: judge narrative and recorded context', async (t) => {
  const p = await open(t)
  assert.match(await p.innerText('main'), /CleanClone checks/)
  await p.click('#tour')
  assert.match(await p.innerText('dialog'), /approv/i)
  await p.click('#next')
  await p.click('#next')
  assert.match(await p.innerText('dialog'), /fresh/i)
})
test('review: per-run commands and runtime', async (t) => {
  const p = await open(t)
  await p.click('[data-run="0"]')
  assert.match(await p.innerText('article details[open]'), /npm run dev/)
  assert.match(await p.innerText('article details[open]'), /v24\.22/)
})

async function uploadReport(p, r) {
  await p.setInputFiles('#file', {
    name: 'evidence.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(r)),
  })
}
async function exportReport(p, type) {
  await p.click('#export')
  const [download] = await Promise.all([
    p.waitForEvent('download'),
    p.click('[data-file="' + type + '"]'),
  ])
  return fs.readFileSync(await download.path(), 'utf8')
}
test('reject each inconsistent import and exclude canaries from the page and downloads', async (t) => {
  const p = await open(t)
  const original = JSON.parse(fs.readFileSync('demo/stale-script.json'))
  await p.selectOption('#fixture', '4')
  for (const change of [
    (r) => {
      r.runs[1].node = 'v18.0.0'
      r.runs[1].limits.memory = 8589934592
    },
    (r) => (r.plans.candidate.contract.status = 503),
    (r) => (r.runs[1].responses[0].body.extra = 'unexpected'),
  ]) {
    const r = structuredClone(original)
    change(r)
    await uploadReport(p, r)
    await p.waitForSelector('#error:not(:empty)')
    assert.match(await p.innerText('#error'), /inconsistent/i)
    assert.equal(await p.innerText('h1'), 'bad-health')
  }
  original.findings[0].evidence = 'ghp\u0000_SYNTHETIC_CANARY_ONLY'
  original.findings[0].action = 'Read(/home/synthetic-canary/config)'
  original.findings[0].inference = 'Bearer\tcanary'
  await uploadReport(p, original)
  await p.waitForSelector('text=Imported report')
  await p.click('nav [data-tab="1"]')
  assert.doesNotMatch(await p.content(), /canary/i)
  for (const type of ['json', 'html'])
    assert.doesNotMatch(await exportReport(p, type), /canary/i)
})
test('LF and CRLF proposals remain applicable after JSON and standalone export at EOF', async (t) => {
  const { prepare } = await import('../src/repair.js')
  const p = await open(t)
  const root = join(dir, 'proposal')
  fs.cpSync('examples/stale-script', root, { recursive: true })
  const file = join(root, 'README.md')
  const health = fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .find((l) => l.includes('GET'))
  for (const eol of ['\n', '\r\n']) {
    await p.goto(url)
    fs.writeFileSync(
      file,
      [health, '', '~~~sh', 'npm ci', 'npm run dev', '~~~'].join(eol),
    )
    const r = {
      schemaVersion: 1,
      mode: 'verify',
      plans: {},
      runs: [],
      verdict: 'blocked',
      reason: 'approval_required',
      exitCode: 2,
    }
    const { diff, candidate } = prepare(root, r)
    r.candidate = {
      diff,
      patchDigest: candidate.patchDigest,
      corrects: 'script_missing',
    }
    await uploadReport(p, r)
    await p.waitForSelector('text=Imported report')
    assert.match(await p.innerText('.diff'), /No newline/)
    const json = JSON.parse(await exportReport(p, 'json'))
    const html = await exportReport(p, 'html')
    const path = join(dir, 'proposal.html')
    fs.writeFileSync(path, html)
    await p.goto(pathToFileURL(path).href)
    const saved = JSON.parse(await exportReport(p, 'json'))
    for (const report of [json, saved]) {
      assert.deepEqual(report.candidate, r.candidate)
      const applied = spawnSync('git', ['apply', '--check', '-'], {
        cwd: root,
        input: report.candidate.diff,
      })
      assert.equal(applied.status, 0, applied.stderr.toString())
    }
  }
})
test('scan CLI errors and static requirements render without losing report fields', async (t) => {
  const p = await open(t)
  for (const args of [
    [],
    ['examples/stale-script', '--target-node', '22', '--json'],
  ]) {
    const r = JSON.parse(
      spawnSync(process.execPath, ['src/cli.js', 'scan', ...args]).stdout,
    )
    await uploadReport(p, r)
    await p.waitForFunction(
      (code) => document.querySelector('article').textContent.includes(code),
      args.length ? 'PORT' : 'invalid_arguments',
    )
    const out = JSON.parse(await exportReport(p, 'json'))
    if (!args.length) assert.deepEqual(out, r)
    else {
      assert.deepEqual(out.contract.requirements, r.contract.requirements)
      assert.match(await p.innerText('article'), /conflict/)
    }
  }
})
test('search reports counts and tour explains readiness and offline generation', async (t) => {
  const p = await open(t)
  await p.selectOption('#fixture', '4')
  await p.click('nav [data-tab="1"]')
  await p.fill('#search', 'script_missing')
  assert.match(await p.innerText('#results'), /1 of 2/)
  await p.click('#tour')
  await p.click('#next')
  await p.click('#next')
  assert.match(await p.innerText('dialog'), /same environment/)
  await p.click('#close')
  await p.selectOption('#fixture', '2')
  await p.click('#tour')
  await p.click('#next')
  assert.match(await p.innerText('dialog'), /no service/i)
})
test('standalone startup rechecks embedded success before painting a verdict', async (t) => {
  const p = await open(t)
  const html = await exportReport(p, 'html')
  const changed = html.replace(/id="data">([^<]+)/, (_, text) => {
    const data = JSON.parse(text)
    data.records.Report.runs[1].node = 'v18.0.0'
    return 'id="data">' + JSON.stringify(data)
  })
  const file = join(dir, 'contradiction.html')
  fs.writeFileSync(file, changed)
  await p.goto(pathToFileURL(file).href)
  assert.doesNotMatch(await p.innerText('body'), /\bVerified\b/i)
  assert.match(await p.innerText('body'), /invalid/i)
})

test('final review prevents unsafe patch and contradictory command from replacing exportable evidence', async (t) => {
  const { digest } = await import('../src/manifest.js')
  const p = await open(t)
  await p.selectOption('#fixture', '1')
  for (const change of [
    (r) => (r.plans.candidate.start = ['npm', 'run', 'does-not-exist']),
    (r) => {
      r.candidate.diff = r.candidate.diff.replace(
        '+npm start',
        '+npm run does-not-exist',
      )
      r.candidate.patchDigest = digest(r.candidate.diff)
    },
    (r) => {
      r.verdict = 'blocked'
      r.exitCode = 2
      r.reason = 'approval_required'
      r.candidate.diff =
        '--- a/README.md\n+++ b/README.md\n@@ -1 +1 @@\n-old\n+/home/cc-synthetic-private-canary/config\n'
      r.candidate.patchDigest = digest(r.candidate.diff)
    },
  ]) {
    const r = JSON.parse(fs.readFileSync('demo/stale-script.json'))
    change(r)
    await uploadReport(p, r)
    await p.waitForSelector('#error:not(:empty)')
    assert.equal(await p.innerText('h1'), 'already-correct')
    for (const type of ['json', 'html'])
      assert.doesNotMatch(
        await exportReport(p, type),
        /does-not-exist|cc-synthetic-private-canary/,
      )
  }
})

test('historical imports identify the limits of approval checks', async (t) => {
  const p = await open(t)
  await p.setInputFiles('#file', 'demo/stale-script.json')
  await p.waitForSelector('text=Imported report')
  assert.match(
    await p.innerText('.context'),
    /original approval cannot be recomputed/i,
  )
})

test('offline scan preserves multiple Boolean response fields through both HTML paths', async (t) => {
  const p = await open(t, 320, 760)
  const project = join(dir, 'boolean-service')
  const output = join(dir, 'boolean-report')
  const expected = { ready: true, db: false, cache_ready: true }
  const body = JSON.stringify(expected)
  const root = { name: 'cache-service', version: '1.0.0' }
  fs.mkdirSync(project)
  for (const [path, content] of Object.entries({
    'package.json': JSON.stringify({
      ...root,
      scripts: { start: 'node app.mjs' },
    }),
    'package-lock.json': JSON.stringify({
      lockfileVersion: 3,
      packages: { '': root },
    }),
    'README.md':
      '~~~sh\nnpm ci\nnpm start\n~~~\nCheck `GET http://localhost:8100/health`. Expect HTTP 200 and `' +
      body +
      '`.',
    'app.mjs': `import {createServer} from 'node:http'
const server=createServer((req,res)=>{
  if(req.method !== 'GET' || req.url !== '/health'){res.writeHead(404).end();return}
  res.writeHead(200).end(JSON.stringify(${body}))
})
server.listen(8100,'127.0.0.1')
`,
  }))
    fs.writeFileSync(join(project, path), content)
  const run = (...args) => {
    const result = spawnSync(process.execPath, ['src/cli.js', ...args], {
      encoding: 'utf8',
    })
    assert.equal(result.status, 0, result.stdout + result.stderr)
    return result.stdout
  }
  const report = JSON.parse(run('scan', project, '--json', '--out', output))
  assert.deepEqual(report.contract.expected, expected)
  run('report', join(output, 'report.json'))
  await uploadReport(p, report)
  await p.waitForFunction(() =>
    document.body.innerText.includes('Imported locally'),
  )
  async function checkBody() {
    assert.equal(
      await p
        .locator('dt', { hasText: 'Expected JSON' })
        .locator('+ dd')
        .innerText(),
      body,
    )
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth),
      320,
    )
    assert.deepEqual(
      JSON.parse(await exportReport(p, 'json')).contract.expected,
      expected,
    )
  }
  await checkBody()
  const saved = join(dir, 'exported.html')
  fs.writeFileSync(saved, await exportReport(p, 'html'))
  for (const file of [saved, join(output, 'report.html')]) {
    await p.goto(pathToFileURL(file).href)
    await checkBody()
  }
})

test('A2 and A6 impossible imports cannot replace JSON or standalone evidence', async (t) => {
  const p = await open(t)
  await p.selectOption('#fixture', '1')
  for (const name of ['stale-script', 'bad-health']) {
    const r = JSON.parse(fs.readFileSync('demo/' + name + '.json'))
    if (r.exitCode === 0) r.runs[1].finished = r.runs[1].started
    else r.runs[1].responses[0].status = 200
    await uploadReport(p, r)
    await p.waitForSelector('#error:not(:empty)')
    assert.equal(await p.innerText('h1'), 'already-correct')
    const good = JSON.parse(await exportReport(p, 'json'))
    const html = await exportReport(p, 'html')
    assert.equal(good.reason, 'unchanged_verified')
    assert.deepEqual(JSON.parse(html.match(/id="data">([^<]+)/)[1]).records.Report, good)
  }
})

for (const [label, headers, exit] of [
  [
    'allows normal guided interaction',
    { 'content-security-policy': "object-src 'none'" },
    0,
  ],
  [
    'rejects script-blocking CSP',
    { 'content-security-policy': "script-src 'none'" },
    1,
  ],
  [
    'rejects an attachment instead of an interactive page',
    { 'content-disposition': 'attachment' },
    1,
  ],
]) {
  test('production monitor ' + label, () => {
    const mock = join(dir, 'response.mjs')
    const summary = join(dir, 'summary-' + exit)
    fs.rmSync(summary, { force: true })
    fs.writeFileSync(
      mock,
      `
      import { readFileSync } from 'node:fs'
      globalThis.fetch=async()=>new Response(readFileSync('dist/index.html'),{
        headers:{'content-type':'text/html; charset=utf-8',...${JSON.stringify(headers)}}})`,
    )
    const run = spawnSync(
      process.execPath,
      ['--import', mock, 'tools/monitor.mjs'],
      {
        encoding: 'utf8',
        timeout: 30000,
        env: { ...process.env, GITHUB_STEP_SUMMARY: summary },
      },
    )
    assert.equal(run.status, exit, run.stderr)
    const result = fs.readFileSync(summary, 'utf8')
    assert.match(result, /Approved SHA-256/)
    assert.equal(result.includes('Both offline guides passed'), exit === 0)
    if (exit) assert.match(result, /browser validation failed/i)
  })
}
