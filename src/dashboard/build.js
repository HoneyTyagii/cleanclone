import fs from 'node:fs'
import { validators, page } from './render.js'
import { parseReport } from './data.js'
const records = {}
for (const name of [
  'stale-script',
  'already-correct',
  'missing-lock',
  'undeclared-import',
  'bad-health',
]) {
  records[name] = parseReport(
    fs.readFileSync('demo/' + name + '.json', 'utf8'),
    validators,
  )
}
fs.mkdirSync('dist', { recursive: true })
fs.writeFileSync('dist/index.html', await page(records, true))
