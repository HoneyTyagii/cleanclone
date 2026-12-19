// Preload in a test child only. Preserve the real stdin channel used for transfer.
import cp from 'node:child_process'
import { promisify } from 'node:util'
import { syncBuiltinESMExports } from 'node:module'
const execute = promisify(cp.execFile)
const fault = process.env.CC_VERIFY_FAULT
let completed = false
cp.execFile = cp.execFile.bind(cp)
cp.execFile[promisify.custom] = (cmd, args, opts) => {
  if (args[1] === 'rm' && fault === 'remove')
    return Promise.reject(new Error('cleanup failure'))
  const pending = execute(cmd, args, opts)
  const wrapped = pending.then((result) => {
    if (args[1] === 'start' && completed && fault === 'string-controls') {
      const run = JSON.parse(result.stdout)
      run.intact = run.emptyTree = run.listener = 'false'
      result.stdout = JSON.stringify(run)
    }
    if (args[1] === 'start') completed = true
    if (args[1] === 'info' && completed && fault === 'drift') {
      const info = JSON.parse(result.stdout)
      info.host.kernel += '-changed'
      result.stdout = JSON.stringify(info)
    }
    return result
  })
  wrapped.child = pending.child
  return wrapped
}
syncBuiltinESMExports()
