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
const directory = process.argv[2] ?? 'dist'
fs.mkdirSync(directory, { recursive: true })
fs.writeFileSync(directory + '/index.html', await page(records, true))
