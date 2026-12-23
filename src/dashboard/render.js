import fs from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import Ajv from 'ajv'
import Ajv2020 from 'ajv/dist/2020.js'
import standalone from 'ajv/dist/standalone/index.js'
import { build } from 'esbuild'
import scan from '../scan/schema.json' with { type: 'json' }
import doctor from '../doctor.schema.json' with { type: 'json' }
import verify from '../verify.schema.json' with { type: 'json' }
import { maxBytes, parseReport, checkPatch } from './data.js'

const read = (name) => fs.readFileSync(new URL(name, import.meta.url), 'utf8')
export const validators = {}
const modules = {}
for (const [name, schema] of Object.entries({
  scan,
  doctor,
  verify,
  findings: scan.properties.findings,
})) {
  const Engine = name === 'doctor' ? Ajv2020 : Ajv
  const ajv = new Engine({ code: { source: true }, ownProperties: true })
  validators[name] = ajv.compile(schema)
  modules[name] = standalone(ajv, validators[name])
}
export async function page(records, demo = false) {
  const { outputFiles } = await build({
    entryPoints: [join(import.meta.dirname, 'view.js')],
    bundle: true,
    minify: true,
    write: false,
    charset: 'ascii',
    plugins: [
      {
        name: 'schemas',
        setup(b) {
          b.onResolve({ filter: /^check:/ }, (args) => ({
            path: args.path.slice(6),
            namespace: 'schema',
          }))
          b.onLoad({ filter: /.*/, namespace: 'schema' }, (args) => ({
            contents: modules[args.path],
            resolveDir: import.meta.dirname,
          }))
        },
      },
    ],
  })
  for (const r of Object.values(records)) await checkPatch(r)
  // Keep notices in the document so offline HTML exports inherit them.
  const notices = read('../../THIRD_PARTY_NOTICES.md')
  if (notices.includes('--')) throw new Error('Invalid HTML comment in notices')
  const js = outputFiles[0].text
  const css = read('style.css')
  const styles = createHash('sha256').update(css).digest('base64')
  const hash = createHash('sha256').update(js).digest('base64')
  const json = JSON.stringify({ records, demo }).replaceAll('<', '\\u003c')
  const summary = Object.values(records)
    .map(
      (r) =>
        r.mode +
        ' · ' +
        r.verdict +
        ' · ' +
        r.reason +
        ' · exit ' +
        r.exitCode +
        ' · ' +
        (r.findings?.length ?? 0) +
        ' diagnostics',
    )
    .join('\n')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'sha256-${styles}'; base-uri 'none'; form-action 'none'"><title>CleanClone · Report explorer</title><!--\n${notices}\n--><style>${css}</style></head><body><noscript><h1>CleanClone · ${demo ? 'Recorded demo' : 'Saved report'}</h1><pre>${summary.replaceAll('<', '&lt;')}</pre></noscript><div id="app"></div><script type="application/json" id="data">${json}</script><script>${js}</script></body></html>`
}
export async function renderFile(args) {
  try {
    const [file] = args
    if (args.length !== 1 || !/\.json$/i.test(file)) throw Error()
    const fd = fs.openSync(
      file,
      fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
    )
    let report
    try {
      const stat = fs.fstatSync(fd)
      if (!stat.isFile() || stat.size > maxBytes) throw Error()
      const buffer = Buffer.alloc(stat.size + 1)
      if (fs.readSync(fd, buffer) !== stat.size) throw Error()
      report = parseReport(
        new TextDecoder('utf8', { fatal: true }).decode(buffer.subarray(0, -1)),
        validators,
      )
    } finally {
      fs.closeSync(fd)
    }
    const path = file.slice(0, -5) + '.html'
    fs.writeFileSync(path, await page({ Report: report }), {
      flag: 'wx',
      mode: 0o600,
    })
    console.log(
      'Rendered ' +
        report.mode +
        ' ' +
        report.verdict +
        ' (source exit ' +
        report.exitCode +
        ')',
    )
    return 0
  } catch {
    console.error(
      'Cannot render report. Check JSON, size, permissions and existing HTML.',
    )
    return 3
  }
}
