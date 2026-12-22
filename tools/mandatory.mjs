// A file with no tests or a premature exit(0) can count as a passing file
// in Node's aggregate totals. Require a completed test summary from each file.
import { resolve } from 'node:path'

export default async function* mandatory(events) {
  const pending = new Set(process.argv.slice(1).map((file) => resolve(file)))
  let total = 0
  let complete = false
  for await (const { type, data } of events) {
    if (type !== 'test:summary') continue
    const { counts, success, file } = data
    const passed =
      success === true &&
      counts.passed > 0 &&
      counts.tests === counts.passed &&
      counts.failed === 0 &&
      counts.cancelled === 0 &&
      counts.skipped === 0 &&
      counts.todo === 0
    if (file) {
      if (passed && pending.delete(resolve(file))) total += counts.passed
    } else {
      complete = passed && counts.passed === total
    }
  }
  if (!complete || pending.size || total === 0) {
    process.exitCode = 1
    yield 'Mandatory suite incomplete, failed or skipped. Check individual file summaries.\n'
  }
}
