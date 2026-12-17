// Preload only in a disposable CLI child. Exercise the actual durable journal.
import fs from 'node:fs'
import cp from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { promisify } from 'node:util'
const fault = process.env.M1_FAULT
const sync = fs.fsyncSync
let starts = 0
let phase
const rename = fs.renameSync
fs.renameSync = (from, to) => {
  if (
    to.endsWith('/owner.json') &&
    fault === 'temp-' + JSON.parse(fs.readFileSync(from)).phase
  )
    process.kill(process.pid, 'SIGKILL')
  rename(from, to)
  if (to.endsWith('/owner.json')) phase = JSON.parse(fs.readFileSync(to)).phase
}
fs.fsyncSync = (fd) => {
  sync(fd)
  if (phase && fault === phase) process.kill(process.pid, 'SIGKILL')
}
const execute = promisify(cp.execFile)
cp.execFile = cp.execFile.bind(cp)
cp.execFile[promisify.custom] = async (cmd, args, options) => {
  if (args[1] === 'rm' && fault === 'remove')
    throw new Error('injected removal failure')
  if (args[1] === 'create' && fault === 'inflight')
    args.splice(2, 0, '--env-file', process.env.M1_FIFO)
  const result = await execute(cmd, args, options)
  if (args[1] === 'info' && fault === 'other-store') {
    const info = JSON.parse(result.stdout)
    info.store.runRoot += '-other'
    result.stdout = JSON.stringify(info)
  }
  if (args[1] === 'info' && fault === 'controller') {
    const info = JSON.parse(result.stdout)
    info.host.cgroupControllers = ['cpu', 'pids']
    result.stdout = JSON.stringify(info)
  }
  if (args[1] === 'info' && fault === 'host-repeat' && starts === 1) {
    const info = JSON.parse(result.stdout)
    info.host.kernel += '-changed'
    result.stdout = JSON.stringify(info)
  }
  if (args[1] === 'start') {
    starts++
    if (starts === 2 && ['samples', 'tree', 'snapshot'].includes(fault)) {
      const data = JSON.parse(result.stdout)
      if (fault === 'samples') data.samples = [100, 200, 300]
      if (fault === 'tree') data.emptyTree = false
      if (fault === 'snapshot') data.intact = false
      result.stdout = JSON.stringify(data)
    }
    if (
      fault === 'runtime' ||
      fault === 'listener' ||
      (fault === 'drift' && starts === 2)
    ) {
      const data = JSON.parse(result.stdout)
      if (fault === 'listener') data.wrongOwnerRejected = false
      else data.npm = 'changed'
      result.stdout = JSON.stringify(data)
    }
  }
  if (
    args[1] === 'container' &&
    args[2] === 'inspect' &&
    fault === 'active-argv'
  ) {
    const [c] = JSON.parse(result.stdout)
    if (c.State.Running) c.Config.CreateCommand[7] = '--unexpected'
    result.stdout = JSON.stringify([c])
  }
  if (args[1] === 'create' && fault === 'before-id')
    process.kill(process.pid, 'SIGKILL')
  if (
    args[1] === 'container' &&
    args[2] === 'inspect' &&
    ['mount', 'deadline', 'argv'].includes(fault)
  ) {
    const [info] = JSON.parse(result.stdout)
    if (fault === 'mount') info.Mounts.push({ Destination: '/unapproved' })
    else if (fault === 'argv') info.Args.push('unexpected')
    else info.Config.Timeout = 0
    result.stdout = JSON.stringify([info])
  }
  return result
}
syncBuiltinESMExports()
if (['stdout', 'stderr'].includes(fault)) {
  const read = fs.readFileSync
  fs.readFileSync = (path, ...args) =>
    path instanceof URL && path.pathname.endsWith('/src/probe.mjs')
      ? `process.${fault}.write('x'.repeat(262145));setInterval(()=>{},1000)`
      : read(path, ...args)
  syncBuiltinESMExports()
}

// Instrument the synthetic helper only. Both planning and invocation see
// the same instrumented build, so these faults exercise the runtime checks.
if (['occupied', 'tamper'].includes(fault)) {
  const read = fs.readFileSync
  fs.readFileSync = (path, ...args) => {
    const data = read(path, ...args)
    if (!(path instanceof URL && path.pathname.endsWith('/closed-probe.mjs')))
      return data
    if (fault === 'occupied')
      return data.replace(
        'const free = net.createServer()',
        `
      const rival=http.createServer((req,res)=>res.end('{"ok":true}'))
      rival.listen(port,'127.0.0.1')
      await once(rival,'listening')
      rival.unref()
      const free=net.createServer()`,
      )
    return data.replace(
      'if (!snapshot()) return false',
      `
      fs.appendFileSync('server.cjs','\\n// altered')
      if(!snapshot())return false`,
    )
  }
  syncBuiltinESMExports()
}

import { policy } from '../src/closed.js'
if (fault === 'wrong-body') policy.contract.body = '{"ok":false}'
if (fault === 'wrong-status') policy.contract.status = 201
if (fault === 'wrong-path') policy.contract.path = '/other'
if (fault === 'wrong-host') policy.contract.host = '192.0.2.1'
if (fault?.startsWith('npm-')) {
  const [, phase, stream] = fault.split('-')
  const args = policy[phase]
  const script =
    'process.' + stream + ".write('x'.repeat(262145));require(process.argv[1])"
  args.unshift('-e', script)
}

if (['seccomp-bytes', 'seccomp-missing'].includes(fault)) {
  const read = fs.readFileSync
  fs.readFileSync = (path, ...args) => {
    if (path === '/usr/share/containers/seccomp.json') {
      if (fault === 'seccomp-missing')
        throw new Error('synthetic unreadable profile')
      return Buffer.concat([read(path), Buffer.from(' ')])
    }
    return read(path, ...args)
  }
  syncBuiltinESMExports()
}
