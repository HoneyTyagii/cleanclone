// Runs only inside a disposable container. All inputs are built into this file.
import fs from 'node:fs'
import net from 'node:net'
import http from 'node:http'
import { once } from 'node:events'
import { spawn, spawnSync } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'

const read = (path) => fs.readFileSync(path, 'utf8').trim()
const cg = (file) => read('/sys/fs/cgroup/' + file)
const status = read('/proc/self/status')
const mounts = read('/proc/self/mountinfo')
  .split('\n')
  .map((line) => {
    const [left, right] = line.split(' - ')
    const [, , , , path, options] = left.split(' ')
    return { path, options: options.split(','), type: right.split(' ')[0] }
  })
const writable = mounts.filter((m) => m.options.includes('rw'))
const mib = 1024 ** 2
const result = {
  node: process.version,
  npm: JSON.parse(read('/opt/npm/package.json')).version,
  isolated: false,
}
const field = (name) =>
  status.match(new RegExp('^' + name + ':\\s+(\\S+)', 'm'))?.[1]
function storage(path, size) {
  const m = mounts.find((x) => x.path === path)
  const stat = fs.statfsSync(path)
  if (
    m?.type !== 'tmpfs' ||
    !['rw', 'nodev', 'noexec', 'nosuid'].every((x) => m.options.includes(x)) ||
    stat.bsize * stat.blocks !== size * mib
  )
    return false
  const file = path + '/limit'
  const fd = fs.openSync(file, 'wx')
  try {
    const chunk = Buffer.alloc(mib, 1)
    for (let n = 0; n < size; n++)
      if (fs.writeSync(fd, chunk) !== mib) return false
    fs.writeSync(fd, Buffer.from('x'))
    return false
  } catch (error) {
    return error.code === 'ENOSPC' && fs.fstatSync(fd).size === size * mib
  } finally {
    fs.closeSync(fd)
    fs.unlinkSync(file)
  }
}
function controls() {
  const [quota, period] = cg('cpu.max').split(' ').map(Number)
  result.limits = {
    cpu: quota / period,
    memory: +cg('memory.max'),
    swap: +cg('memory.swap.max'),
    pids: +cg('pids.max'),
  }
  const privileged = ['CapEff', 'CapBnd', 'CapPrm', 'CapAmb'].some(
    (k) => !/^0+$/.test(field(k)),
  )
  result.restricted =
    process.getuid() === 1000 &&
    !privileged &&
    field('Seccomp') === '2' &&
    field('NoNewPrivs') === '1' &&
    !/^0\s+0\s/.test(read('/proc/self/uid_map')) &&
    process.env.CC_M1_CANARY === undefined
  const allowed = new Set([
    '/proc',
    '/dev/pts',
    '/dev/mqueue',
    '/dev/null',
    '/dev/zero',
    '/dev/full',
    '/dev/tty',
    '/dev/random',
    '/dev/urandom',
    '/work',
    '/tmp',
  ])
  result.mounts =
    writable.every((m) => allowed.has(m.path)) &&
    mounts.find((m) => m.path === '/')?.options.includes('ro')
  result.loopbackOnly = fs.readdirSync('/sys/class/net').join() === 'lo'
  if (
    !process.version.startsWith('v24.') ||
    !result.restricted ||
    !result.mounts ||
    !result.loopbackOnly ||
    quota !== period ||
    period <= 0 ||
    cg('memory.max') !== '536870912' ||
    cg('memory.swap.max') !== '0' ||
    cg('pids.max') !== '128'
  )
    return false
  result.storage = { work: storage('/work', 192), temp: storage('/tmp', 32) }
  return result.storage.work && result.storage.temp
}

// /proc/net/tcp rows identify both the listener and the accepted socket.
function owns(pid, port, peer, state, evidence) {
  const hex = (n) => n.toString(16).toUpperCase().padStart(4, '0')
  const rows = read('/proc/net/tcp')
    .split('\n')
    .slice(1)
    .map((x) => x.trim().split(/\s+/))
  const match = rows.filter(
    (r) =>
      r[1] === '0100007F:' + hex(port) &&
      r[3] === state &&
      (!peer || r[2] === '0100007F:' + hex(peer)),
  )
  if (match.length !== 1) return false
  const target = 'socket:[' + match[0][9] + ']'
  const owners = fs
    .readdirSync('/proc')
    .filter((x) => /^\d+$/.test(x))
    .filter((p) => {
      const dir = '/proc/' + p + '/fd/'
      return fs.readdirSync(dir).some((fd) => {
        try {
          return fs.readlinkSync(dir + fd) === target
        } catch (e) {
          if (e.code !== 'ENOENT') throw e
          return false
        }
      })
    })
  if (owners.length !== 1 || owners[0] !== String(pid)) return false
  if (evidence) {
    if (evidence.inode && evidence.inode !== target) return false
    evidence.inode = target
  }
  return true
}
async function sample(pid, port, listener, contract) {
  const socket = net.connect(port, contract.host)
  socket.setTimeout(1000, () => socket.destroy(new Error('timeout')))
  try {
    await once(socket, 'connect')
    for (let i = 0; i < 20 && !owns(pid, port, socket.localPort, '01'); i++)
      await wait(10)
    if (
      !owns(pid, port, 0, '0A', listener) ||
      !owns(pid, port, socket.localPort, '01')
    )
      return false
    socket.write(
      'GET ' +
        contract.path +
        ' HTTP/1.1\r\nHost: ' +
        contract.host +
        ':' +
        port +
        '\r\nConnection: close\r\n\r\n',
    )
    let data = ''
    for await (const part of socket) {
      data += part
      if (data.length > 65536) return false
    }
    const boundary = data.indexOf('\r\n\r\n')
    if (result.responses) {
      if (boundary < 0 || !owns(pid, port, 0, '0A', listener)) return false
      const status = Number(/^HTTP\/1\.1 (\d{3}) /.exec(data)?.[1])
      if (status < 200 || status > 599 || !Number.isInteger(status)) return false
      // A non-matching status is conclusive even for an empty 204 response.
      const response = { status, attributed: true, reason: 'status_mismatch' }
      const chunk = /^([a-f0-9]+)\r\n([^\r\n]+)\r\n0\r\n\r\n$/i.exec(
        data.slice(boundary + 4),
      )
      if (chunk && parseInt(chunk[1], 16) === Buffer.byteLength(chunk[2])) {
        try {
          const body = JSON.parse(chunk[2])
          if (typeof body?.ok === 'boolean' && Object.keys(body).length === 1)
            response.body = body
        } catch {
          // Unknown bodies are omitted from the report.
        }
      }
      if (status === contract.status)
        response.reason = JSON.stringify(response.body) === contract.body ? null : 'body_mismatch'
      result.responses.push(response)
      return true
    }
    if (
      boundary < 0 ||
      !data.startsWith('HTTP/1.1 ' + contract.status + ' ') ||
      data.slice(boundary + 4) !== contract.body
    ) {
      result.error = 'contract_mismatch'
      return false
    }
    return owns(pid, port, 0, '0A', listener)
  } finally {
    socket.destroy()
  }
}
function identity(pid) {
  const parts = read('/proc/' + pid + '/stat')
    .split(') ')
    .at(-1)
    .split(' ')
  return { parent: Number(parts[1]), start: parts[19] }
}

// Both npm phases share one byte budget per stream. Drain through close.

function launch(args) {
  result.output ??= { stdout: 0, stderr: 0 }
  const child = spawn(process.execPath, args, {
    env: { PATH: '/usr/bin:/bin', HOME: '/tmp' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  for (const stream of ['stdout', 'stderr']) {
    child[stream].on('data', (chunk) => {
      result.output[stream] += chunk.length
      if (result.output[stream] > 256 * 1024) {
        // This helper is PID 1. Exiting also terminates descendants in its private PID namespace.
        child.kill('SIGKILL')
        fs.writeSync(
          1,
          JSON.stringify({ isolated: false, error: 'output_limit', stream }),
        )
        process.exit(0)
      }
    })
  }
  return child
}

async function readiness() {
  const diagnostic = {
    host: '127.0.0.1',
    path: '/health',
    status: 200,
    body: '{"ok":true}',
  }
  fs.writeFileSync('server.cjs', serviceSource)
  fs.writeFileSync(
    'package.json',
    JSON.stringify({
      name: 'cc-synthetic',
      version: '1.0.0',
      scripts: {
        start: 'node server.cjs',
        preserve: 'exit 7',
        serve: 'exit 0',
      },
    }),
  )
  const npm = launch([
    '/opt/npm/bin/npm-cli.js',
    '--offline',
    '--ignore-scripts',
    'start',
  ])
  const done = once(npm, 'exit')
  const competitor = http.createServer((req, res) => res.end('{"ok":true}'))
  let pid
  try {
    for (
      let n = 0;
      n < 250 && !fs.existsSync('ready') && npm.exitCode === null;
      n++
    )
      await wait(20)
    const ready = JSON.parse(read('ready'))
    pid = ready.pid
    const { port } = ready
    const initial = identity(pid)
    const npmStart = identity(npm.pid).start
    const executable = (p) => fs.readlinkSync('/proc/' + p + '/exe')
    const parent = initial.parent
    const parentStart = identity(parent).start
    function sameChain() {
      const current = identity(pid)
      return (
        npm.exitCode === null &&
        npm.signalCode === null &&
        identity(npm.pid).start === npmStart &&
        executable(npm.pid) === process.execPath &&
        current.start === initial.start &&
        current.parent === parent &&
        executable(pid) === process.execPath &&
        read('/proc/' + pid + '/cmdline') === 'node\0server.cjs\0' &&
        (parent === npm.pid ||
          (identity(parent).parent === npm.pid &&
            identity(parent).start === parentStart &&
            executable(parent) === fs.realpathSync('/bin/sh')))
      )
    }
    result.npmChain = sameChain()
    if (!result.npmChain) return false
    result.wrongOwnerRejected = !owns(npm.pid, port, 0, '0A')
    competitor.listen(0, '127.0.0.1')
    await once(competitor, 'listening')
    const other = competitor.address().port
    result.competitorRejected =
      (await sample(process.pid, other, {}, diagnostic)) && !(await sample(pid, other, {}, diagnostic))
    process.kill(pid, 'SIGUSR2')
    // The diagnostic intentionally creates and reaps a short-lived npm child.
    // Finish that stimulus before enumerating descriptors for HTTP attribution.
    for (let n = 0; n < 250 && !fs.existsSync('serving'); n++) await wait(20)
    if (!fs.existsSync('serving')) return false
    const start = performance.now()
    result.attributedSamples = 0
    for (let i = 0; i < 3; i++) {
      if (i) await wait(510)
      if (!sameChain() || !(await sample(pid, port, {}, diagnostic)) || !sameChain()) break
      result.attributedSamples++
    }
    result.spanMs = Math.floor(performance.now() - start)
    process.kill(pid, 'SIGTERM')
    await done
    result.traceControl = JSON.parse(read('trace-control'))
    result.delegations = ['startup', 'serving', 'shutdown'].map((phase) => ({
      phase,
      ...JSON.parse(read(phase)),
    }))
    return (
      result.wrongOwnerRejected &&
      result.attributedSamples === 3 &&
      result.spanMs >= 1000 &&
      result.spanMs < 15000 &&
      npm.exitCode === 0
    )
  } finally {
    competitor.close()
    if (npm.exitCode === null && !npm.signalCode) npm.kill()
  }
}
function count(path, key) {
  return Number(
    cg(path)
      .split('\n')
      .find((line) => line.startsWith(key + ' '))
      .split(' ')[1],
  )
}

async function exerciseLimits() {
  // Run only after checking the actual cgroup bounds. All loads are finite.
  const before = count('cpu.stat', 'nr_throttled')
  const busy = spawnSync(
    process.execPath,
    [
      '-e',
      `
    const work='const stop=Date.now()+600; while(Date.now()<stop){}'
    const {Worker}=require('node:worker_threads')
    for(let i=0;i<3;i++)new Worker(work,{eval:true})
  `,
    ],
    { timeout: 4000 },
  )
  result.cpuThrottled =
    busy.status === 0 && count('cpu.stat', 'nr_throttled') > before

  const pids = count('pids.events', 'max')
  const children = []
  try {
    for (let i = 0; i < 129; i++) {
      const child = spawn('/bin/sh', ['-c', 'read token'], {
        stdio: ['pipe', 'ignore', 'ignore'],
      })
      child.stdin.on('error', () => {})
      try {
        await once(child, 'spawn')
      } catch (e) {
        if (e.code === 'EAGAIN') break
        throw e
      }
      children.push(child)
    }
    result.pidDenied = count('pids.events', 'max') > pids
  } finally {
    await Promise.all(
      children.map((child) => {
        const exited = once(child, 'exit')
        child.stdin.end()
        return exited
      }),
    )
  }
  const oom = count('memory.events', 'oom_kill')
  const memory = spawnSync(
    process.execPath,
    [
      '-e',
      `
    const chunks=[]
    for(let i=0;i<33;i++)chunks.push(Buffer.alloc(16*1024*1024,1))
  `,
    ],
    { timeout: 7000 },
  )
  result.memoryEnforced =
    memory.signal === 'SIGKILL' && count('memory.events', 'oom_kill') > oom
  return result.cpuThrottled && result.pidDenied && result.memoryEnforced
}

function delegation() {
  // A caught denial and an allowed short-lived child both disappear before polling.
  const test = spawnSync(
    process.execPath,
    [
      '--permission',
      '-e',
      `
    let events=0
    require('node:diagnostics_channel').channel('tracing:child_process.spawn:start').subscribe(()=>events++)
    try { require('node:child_process').execFileSync(process.execPath,['-v']) }
    catch(e){ if(e.code==='ERR_ACCESS_DENIED')process.stdout.write('denied:'+events) }
  `,
    ],
    { timeout: 3000, encoding: 'utf8' },
  )
  result.caughtDenial = test.stdout?.startsWith('denied:')
  result.deniedEvents = Number(test.stdout?.split(':')[1])
  const brief = spawnSync(
    process.execPath,
    [
      '-e',
      `
    const r=require('node:child_process').spawnSync(process.execPath,['/opt/npm/bin/npm-cli.js','--version'])
    process.stdout.write(String(r.status))
  `,
    ],
    { timeout: 5000, encoding: 'utf8' },
  )
  result.briefNpmExited = brief.stdout === '0'
  // Compare equivalent launches using only a generated dependency-free package.
  fs.writeFileSync(
    'package.json',
    JSON.stringify({
      name: 'm1-control',
      version: '1.0.0',
      scripts: {
        start: 'node server.js',
        preserve: 'exit 7',
        serve: 'exit 0',
      },
    }),
  )
  fs.writeFileSync(
    'server.js',
    `
    const {spawnSync}=require('node:child_process')
    const child=spawnSync(process.execPath,['/opt/npm/bin/npm-cli.js','run','serve'])
    process.exit(child.status ?? 99)
  `,
  )
  const start = (flags) =>
    spawnSync(
      process.execPath,
      ['/opt/npm/bin/npm-cli.js', '--offline', ...flags, 'start'],
      { timeout: 8000, encoding: 'utf8', maxBuffer: 262144 },
    ).status
  result.normalStart = start([])
  result.suppressedStart = start(['--ignore-scripts'])
  result.hookSuppressionReproduced =
    result.normalStart === 7 && result.suppressedStart === 0
  result.lifecycleCoverage = false
}
try {
  if (controls()) {
    const socket = net.connect(443, '192.0.2.1')
    socket.setTimeout(1000, () => socket.destroy())
    result.egressDenied = await new Promise((resolve) => {
      socket.once('error', (e) => resolve(e.code === 'ENETUNREACH'))
      socket.once('connect', () => resolve(false))
      socket.once('close', () => resolve(false))
    })
    socket.destroy()
    if (typeof closedTrial === 'function') {
      result.isolated = result.egressDenied && (await closedTrial())
    } else {
      result.ready = await readiness()
      result.isolated = result.egressDenied && result.ready
      if (result.isolated) {
        delegation()
        result.isolated = await exerciseLimits()
      }
    }
  }
} catch (error) {
  result.error = error.code || 'probe_error'
}
console.log(JSON.stringify(result))
