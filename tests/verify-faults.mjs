// Preload in a test child only. Preserve the real stdin channel used for transfer.
import cp from 'node:child_process'
import { promisify } from 'node:util'
import { syncBuiltinESMExports } from 'node:module'
const execute = promisify(cp.execFile)
const fault = process.env.CC_VERIFY_FAULT
let completed = false
let starts = 0
cp.execFile = cp.execFile.bind(cp)
cp.execFile[promisify.custom] = (cmd, args, opts) => {
  if (args[1] === 'rm' && fault === 'remove')
    return Promise.reject(new Error('cleanup failure'))
  // Delay only the second candidate in an otherwise identical replay.
  if (
    fault === 'probe-timeout' &&
    args[1] === 'exec' &&
    starts === 2 &&
    args.at(-1).includes('/tmp/ready')
  ) {
    args = [...args]
    args[args.length - 1] = args
      .at(-1)
      .replace(
        'clearInterval(t)',
        "{clearInterval(t);process.kill(1,'SIGUSR2')}",
      )
  }
  const pending = execute(cmd, args, opts)
  const wrapped = pending.then(async (result) => {
    if (args[1] === 'start' && completed && fault === 'string-controls') {
      const run = JSON.parse(result.stdout)
      run.intact = run.emptyTree = run.listener = 'false'
      result.stdout = JSON.stringify(run)
    }
    // Inject observations only in this test process after real isolated runs.
    if (args[1] === 'start') {
      completed = true
      starts++
      const run = JSON.parse(result.stdout)
      if (fault === 'early-exit') {
        run.responses = run.responses.slice(0, 1)
        run.samples = run.samples.slice(0, 1)
        run.startExit = 1
        run.signal = null
        run.outcome = 'service_exited'
      }
      // The injected full-window traces must fit inside real attempt times.
      if (fault === 'wrong-body' || (fault === 'mixed' && starts === 3))
        await new Promise((resolve) => setTimeout(resolve, 15000))
      if (fault === 'wrong-body') {
        run.samples = []
        run.responses = Array.from({ length: 30 }, (_, i) => ({
          elapsed: 200 + 500 * i,
          attributed: true,
          status: 200,
          body: { ok: false },
          reason: 'body_mismatch',
        }))
        run.outcome = 'body_mismatch'
      }
      if (fault === 'mixed' && starts === 3) {
        run.samples = [14200, 14710]
        run.responses = run.samples.map((elapsed) => ({
          ...run.responses.at(-1),
          elapsed,
        }))
        run.outcome = 'readiness_timeout'
      }
      result.stdout = JSON.stringify(run)
    }
    if (args[1] === 'image' && completed && fault === 'image-drift') {
      const images = JSON.parse(result.stdout)
      images[0].Digest = 'sha256:' + '1'.repeat(64)
      result.stdout = JSON.stringify(images)
    }
    if (args[1] === 'info' && fault === 'controller') {
      const info = JSON.parse(result.stdout)
      info.host.cgroupControllers = ['cpu', 'pids']
      result.stdout = JSON.stringify(info)
    }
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

// Probe faults are part of the helper bytes at plan time. They never edit
// the reviewed application, its commands, the contract or the returned JSON.
import fs from 'node:fs'
if (fault?.startsWith('probe-')) {
  const read = fs.readFileSync
  fs.readFileSync = (path, ...args) => {
    const source = read(path, ...args)
    if (!(path instanceof URL)) return source
    if (fault === 'probe-body' && path.pathname.endsWith('/probe.mjs'))
      return source.replace(
        'const boundary = data.indexOf',
        // Corrupt only the chunk on the receive side, before HTTP parsing.
        String.raw`data = data.replace('b\r\n{"ok":true}', 'c\r\n{"ok":false}')
        const boundary = data.indexOf`,
      )
    if (!path.pathname.endsWith('/closed-probe.mjs')) return source
    if (fault === 'probe-exit')
      return source.replace(
        'result.samples.push(elapsed)',
        "result.samples.push(elapsed); process.kill(pid, 'SIGKILL')",
      )
    if (fault === 'probe-timeout')
      return source
        .replace(
          'const repair = !policy',
          `
        let stall = false
        process.once('SIGUSR2', () => { stall = true })
        const repair = !policy`,
        )
        .replace(
          'result.samples.push(elapsed)',
          'result.samples.push(elapsed); if (stall) await wait(timeout)',
        )
    return source
  }
  syncBuiltinESMExports()
}
