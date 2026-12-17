import { consistent } from '../src/report.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import net from 'node:net'
import { networkInterfaces } from 'node:os'
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { flags } from '../src/runner.js'

const image = process.env.CLEANCLONE_TEST_IMAGE?.replace(/^sha256:/, '')
assert.match(
  image || '',
  /^[a-f0-9]{64}$/,
  'Set CLEANCLONE_TEST_IMAGE to the local probe image ID',
)
const args = ['src/cli.js', 'doctor', '--image', image]
const podman = (...args) =>
  execFileSync('podman', ['--remote=false', ...args], {
    encoding: 'utf8',
    timeout: 98000,
  }).trim()
const containers = () =>
  podman('ps', '-a', '--filter', 'label=io.cleanclone.m1', '-q')
function doctor(argv = args) {
  const r = spawnSync(process.execPath, argv, {
    encoding: 'utf8',
    timeout: 195000,
    env: { ...process.env, CC_M1_CANARY: 'test-value' },
  })
  assert.equal(r.status, 2, r.stdout)
  assert.doesNotMatch(r.stdout, /test-value/)
  return JSON.parse(r.stdout)
}
test('two isolated attempts reproduce suppressed hook and withhold verification', () => {
  const report = doctor()
  assert.equal(report.reason, 'lifecycle_unproven', JSON.stringify(report.runs))
  assert.equal(report.cleanup, 'confirmed')
  assert.equal(report.runs.length, 2)
  for (const r of report.runs) {
    assert.ok(
      r.isolated &&
        r.pidDenied &&
        r.cpuThrottled &&
        r.memoryEnforced &&
        r.egressDenied,
    )
    assert.ok(
      r.storage.work &&
        r.storage.temp &&
        r.wrongOwnerRejected &&
        r.caughtDenial,
    )
    assert.ok(r.npmChain && r.competitorRejected)
    assert.deepEqual(
      r.delegations.map((x) => [x.phase, x.exit]),
      [
        ['startup', 0],
        ['serving', 0],
        ['shutdown', 0],
      ],
    )
    assert.deepEqual(r.traceControl, { code: 0, events: 1 })
    assert.equal(r.lifecycleCoverage, false)
    console.log({
      span: r.spanMs,
      events: r.delegations.map((x) => x.events),
      denied: r.deniedEvents,
    })
    assert.equal(r.attributedSamples, 3)
    assert.ok(r.spanMs >= 1000)
    assert.deepEqual([r.normalStart, r.suppressedStart], [7, 0])
  }
  // Reconstruct JSON independently using a sorted property whitelist.
  function hash(data) {
    const keys = new Set()
    JSON.stringify(data, (key, value) => {
      keys.add(key)
      return value
    })
    return (
      'sha256:' +
      createHash('sha256')
        .update(JSON.stringify(data, [...keys].sort()))
        .digest('hex')
    )
  }
  const source =
    'const serviceSource=' +
    JSON.stringify(readFileSync('src/npm-service.cjs', 'utf8')) +
    ';\n' +
    readFileSync('src/probe.mjs', 'utf8')
  const environment = hash(report.profile)
  assert.equal(environment, report.environmentDigest)
  assert.equal(hash(report.profile.expectedObservation), report.observedDigest)
  assert.equal(
    hash({
      environment,
      operation: {
        kind: 'synthetic-m1',
        argv: ['/usr/bin/node', '--input-type=module', '-e', source],
      },
    }),
    report.executionDigest,
  )
  const stale = doctor([...args, '--expect', 'sha256:' + '0'.repeat(64)])
  assert.equal(stale.reason, 'approval_invalid')
  assert.deepEqual(stale.runs, [])
  const repeat = doctor([...args, '--expect', report.executionDigest])
  assert.equal(repeat.reason, 'lifecycle_unproven')
  assert.equal(repeat.executionDigest, report.executionDigest)
  assert.equal(repeat.observedDigest, report.observedDigest)
  assert.equal(containers(), '')
})
for (const signal of ['SIGTERM', 'SIGKILL']) {
  test('serialize active runs and clean up after ' + signal, async () => {
    assert.equal(containers(), '')
    const child = spawn(process.execPath, args, { stdio: 'ignore' })
    const done = once(child, 'exit')
    try {
      for (
        let i = 0;
        i < 40 && !podman('ps', '--filter', 'label=io.cleanclone.m1', '-q');
        i++
      )
        await wait(50)
      assert.ok(containers())
      assert.equal(doctor(['src/cli.js', 'doctor']).reason, 'runner_busy')
    } finally {
      child.kill(signal)
      await done
      assert.equal(
        doctor(['src/cli.js', 'doctor']).reason,
        'local_image_required',
      )
      assert.equal(containers(), '')
    }
  })
}
test('engine terminates a synthetic timer independently of the CLI', async () => {
  const name = 'cc-timer-' + randomUUID()
  const id = podman(
    'create',
    '--name',
    name,
    '--label',
    'io.cleanclone.timer=' + name,
    ...flags,
    image,
    '-e',
    'setTimeout(()=>{},120000)',
  )
  try {
    const start = Date.now()
    const supervisor = spawn(
      process.execPath,
      [
        '-e',
        `require('node:child_process').execFileSync('podman',['--remote=false','start',process.argv[1]]);setInterval(()=>{},1000)`,
        id,
      ],
      { stdio: 'ignore' },
    )
    try {
      for (
        let i = 0;
        i < 60 &&
        podman('inspect', '--format', '{{.State.Running}}', id) !== 'true';
        i++
      )
        await wait(50)
      assert.equal(
        podman('inspect', '--format', '{{.State.Running}}', id),
        'true',
      )
    } finally {
      if (supervisor.exitCode === null) {
        const done = once(supervisor, 'exit')
        supervisor.kill('SIGKILL')
        await done
      }
    }
    const pid = podman('inspect', '--format', '{{.State.Pid}}', id)
    const path = readFileSync('/proc/' + pid + '/cgroup', 'utf8')
      .trim()
      .split('::')[1]
    const parts = path.split('/').filter(Boolean)
    assert.ok(parts.length > 0 && !parts.includes('..'))
    while (parts.length) {
      const read = (file) =>
        readFileSync(
          '/sys/fs/cgroup/' + parts.join('/') + '/' + file,
          'utf8',
        ).trim()
      const [quota, period] = read('cpu.max').split(' ')
      assert.ok(quota === 'max' || Number(quota) / Number(period) >= 1)
      for (const [file, min] of [
        ['memory.max', 536870912],
        ['pids.max', 128],
        ['memory.swap.max', 0],
      ]) {
        const value = read(file)
        assert.ok(value === 'max' || Number(value) >= min)
      }
      parts.pop()
    }
    const waitCode = podman('wait', id)
    const elapsed = Date.now() - start
    const [stopped] = JSON.parse(podman('inspect', id))
    console.log({ waitCode, elapsed, status: stopped.State.Status })
    assert.equal(stopped.State.Running, false)
    assert.equal(stopped.State.OOMKilled, false)
    assert.notEqual(waitCode, '0')
    assert.ok(elapsed >= 89000 && elapsed <= 95000)
  } finally {
    const [info] = JSON.parse(podman('inspect', id))
    assert.equal(info.Config.Labels['io.cleanclone.timer'], name)
    assert.equal(info.Id, id)
    podman('rm', '--force', id)
  }
})

function inject(fault, argv = args) {
  return spawnSync(
    process.execPath,
    ['--import', './tests/faults.mjs', ...argv],
    {
      encoding: 'utf8',
      env: { ...process.env, M1_FAULT: fault },
      timeout: 30000,
    },
  )
}
for (const phase of ['intent', 'before-id', 'created']) {
  test('restart reconciles crash at ' + phase, () => {
    assert.equal(containers(), '')
    const crash = inject(phase)
    assert.equal(crash.signal, 'SIGKILL', crash.stderr)
    const id = containers()
    if (phase === 'intent') assert.equal(id, '')
    else
      assert.equal(JSON.parse(podman('inspect', id))[0].State.Status, 'created')
    assert.equal(
      doctor(['src/cli.js', 'doctor']).reason,
      'local_image_required',
    )
    assert.equal(containers(), '')
  })
}
test('persistent removal failure blocks next invocation until recovery', () => {
  assert.equal(containers(), '')
  try {
    const first = inject('remove')
    assert.equal(first.status, 2, first.stderr)
    const report = JSON.parse(first.stdout)
    assert.equal(report.reason, 'cleanup_failed')
    assert.equal(report.runs.length, 1)
    const id = containers()
    assert.ok(id)
    const retry = inject('remove')
    assert.equal(retry.status, 2)
    assert.equal(JSON.parse(retry.stdout).reason, 'cleanup_failed')
    assert.equal(JSON.parse(retry.stdout).runs, undefined)
    assert.equal(containers(), id)
  } finally {
    assert.equal(
      doctor(['src/cli.js', 'doctor']).reason,
      'local_image_required',
    )
    assert.equal(containers(), '')
  }
})
for (const fault of ['mount', 'deadline', 'argv']) {
  test('reject inspected ' + fault + ' drift before start', () => {
    const r = inject(fault)
    assert.equal(r.status, 2, r.stderr)
    const report = JSON.parse(r.stdout)
    assert.equal(report.reason, 'unsafe_container')
    assert.deepEqual(report.runs, [])
    assert.equal(containers(), '')
  })
}

for (const local of [true, false]) {
  test(
    'isolate controlled host ' +
      (local ? 'loopback' : 'private IPv4') +
      ' endpoint',
    async () => {
      const address = local
        ? '127.0.0.1'
        : Object.values(networkInterfaces())
            .flat()
            .find(
              (a) =>
                !a.internal &&
                a.family === 'IPv4' &&
                /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address),
            )?.address
      assert.ok(address, 'controlled test requires a private IPv4 interface')
      let hits = 0
      const server = net.createServer((socket) => {
        if (socket.remoteAddress !== address) return socket.destroy()
        hits++
        socket.end('controlled')
      })
      server.listen(0, address)
      await once(server, 'listening')
      try {
        const port = server.address().port
        const control = async () => {
          const c = net.connect(port, address)
          let data = ''
          for await (const b of c) data += b
          assert.equal(data, 'controlled')
        }
        await control()
        const code = `const s=require('node:net').connect(${port},${JSON.stringify(address)})
    s.on('connect',()=>process.exit(1))
    s.on('error',e=>console.log(e.code))
    s.setTimeout(2000,()=>process.exit(2))`
        const { stdout } = await promisify(execFile)(
          'podman',
          ['--remote=false', 'run', '--rm', ...flags, image, '-e', code],
          { timeout: 10000 },
        )
        assert.equal(stdout.trim(), local ? 'ECONNREFUSED' : 'ENETUNREACH')
        await control()
        assert.equal(hits, 2)
      } finally {
        server.close()
      }
    },
  )
}
for (const stream of ['stdout', 'stderr']) {
  test('terminate and clean up on ' + stream + ' overflow', () => {
    const r = inject(stream)
    assert.equal(r.status, 2)
    const report = JSON.parse(r.stdout)
    assert.equal(report.reason, 'output_limit')
    assert.equal(report.cleanup, 'confirmed')
    assert.equal(containers(), '')
  })
}

for (const [fault, reason, length] of [
  ['runtime', 'profile_mismatch', 1],
  ['controller', 'unsafe_profile', 0],
  ['listener', 'listener_unattributed', 1],
  ['drift', 'environment_drift', 2],
]) {
  test('fail closed on ' + fault + ' evidence', () => {
    const r = inject(fault)
    assert.equal(r.status, 2, r.stderr)
    const report = JSON.parse(r.stdout)
    assert.equal(report.reason, reason)
    assert.equal(report.runs?.length ?? 0, length)
    assert.equal(containers(), '')
  })
}

test('host sentinel and private Unix socket remain inaccessible', async () => {
  const dir = mkdtempSync('/tmp/cc-m1-')
  const file = dir + '/marker'
  const socket = dir + '/socket'
  const token = randomUUID()
  const server = net.createServer((c) => c.destroy())
  try {
    writeFileSync(file, token)
    server.listen(socket)
    await once(server, 'listening')
    const code = `const fs=require('node:fs')
      if(fs.existsSync(process.argv[1]))process.exit(1)
      const s=require('node:net').connect(process.argv[2])
      s.once('connect',()=>process.exit(2))
      s.once('error',e=>console.log(e.code))`
    assert.equal(
      podman('run', '--rm', ...flags, image, '-e', code, file, socket),
      'ENOENT',
    )
    assert.equal(readFileSync(file, 'utf8'), token)
  } finally {
    server.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

import { openSync, closeSync, constants, existsSync } from 'node:fs'
import { homedir } from 'node:os'
const journal = homedir() + '/.cleanclone-m1/owner.json'
const plan = () => doctor([...args, '--plan'])
const approved = (digest) => [...args, '--approve', digest]
test('plan creates nothing and stale approval cannot release the control', () => {
  const p = plan()
  assert.equal(p.reason, 'approval_required')
  assert.deepEqual(p.runs, [])
  const stale = doctor(approved('sha256:' + '0'.repeat(64)))
  assert.equal(stale.reason, 'approval_invalid')
  assert.deepEqual(stale.runs, [])
  assert.equal(containers(), '')
})
test('two fresh normal lifecycle attempts require one reviewed digest', () => {
  const p = plan()
  const r = spawnSync(process.execPath, approved(p.executionDigest), {
    encoding: 'utf8',
    timeout: 195000,
  })
  const report = JSON.parse(r.stdout)
  assert.equal(r.status, 0, report.reason)
  assert.equal(report.verdict, 'feasible')
  assert.ok(consistent(report, p.executionDigest))
  for (const patch of [
    { isolated: false },
    { install: 7 },
    { samples: [1, 2, 3] },
    { samples: [1, 2, 16000] },
    { observedDigest: 'sha256:' + '0'.repeat(64) },
    { output: { stdout: 262145, stderr: 0 } },
    { emptyTree: false },
    { listener: false },
  ]) {
    const altered = structuredClone(report)
    Object.assign(altered.runs[1], patch)
    assert.equal(consistent(altered, p.executionDigest), false)
  }
  assert.equal(consistent(report, 'sha256:' + '0'.repeat(64)), false)
  assert.equal(report.executionDigest, p.executionDigest)
  assert.equal(report.observedDigest, p.environmentDigest)
  assert.equal(report.cleanup, 'confirmed')
  assert.equal(report.runs.length, 2)
  for (const run of report.runs) {
    assert.deepEqual(
      [run.install, run.startExit, run.emptyTree, run.intact],
      [0, 0, true, true],
    )
    assert.equal(run.samples.length, 3)
    assert.ok(run.samples[2] - run.samples[0] >= 1000 && run.samples[2] < 15000)
    assert.equal(run.observedDigest, p.environmentDigest)
    console.log({ closedSamples: run.samples })
  }
  assert.equal(containers(), '')
})
for (const [fault, reason, count] of [
  ['samples', 'listener_unattributed', 2],
  ['snapshot', 'lifecycle_unproven', 2],
  ['tree', 'lifecycle_unproven', 2],
  ['host-repeat', 'environment_drift', 1],
]) {
  test('invalidate first success on ' + fault, () => {
    const r = inject(fault, approved(plan().executionDigest))
    const report = JSON.parse(r.stdout)
    assert.equal(r.status, 2)
    assert.equal(report.reason, reason)
    assert.equal(report.runs.length, count)
    assert.equal(containers(), '')
  })
}
for (const phase of ['temp-intent', 'temp-created', 'running']) {
  test('reconcile interrupted journal at ' + phase, () => {
    const r = inject(phase, approved(plan().executionDigest))
    assert.equal(r.signal, 'SIGKILL')
    if (phase.startsWith('temp')) assert.ok(existsSync(journal + '.new'))
    assert.equal(
      doctor(['src/cli.js', 'doctor']).reason,
      'local_image_required',
    )
    assert.equal(containers(), '')
    assert.ok(!existsSync(journal) && !existsSync(journal + '.new'))
  })
}
test('in-flight Podman create blocks recovery until the stopped container appears', async () => {
  const dir = mkdtempSync('/tmp/cc-flight-')
  const fifo = dir + '/empty.env'
  execFileSync('mkfifo', [fifo])
  const cli = spawn(
    process.execPath,
    ['--import', './tests/faults.mjs', ...args],
    {
      stdio: 'ignore',
      env: { ...process.env, M1_FAULT: 'inflight', M1_FIFO: fifo },
    },
  )
  const done = once(cli, 'exit')
  let fd
  try {
    for (let n = 0; n < 150; n++) {
      try {
        fd = openSync(fifo, constants.O_WRONLY | constants.O_NONBLOCK)
        break
      } catch (e) {
        if (e.code !== 'ENXIO') throw e
      }
      await wait(20)
    }
    assert.ok(fd !== undefined)
    cli.kill('SIGKILL')
    await done
    const blocked = doctor(['src/cli.js', 'doctor'])
    assert.equal(blocked.reason, 'ownership_uncertain')
    assert.equal(containers(), '')
    assert.ok(existsSync(journal))
  } finally {
    if (fd !== undefined) closeSync(fd)
    if (cli.exitCode === null && !cli.signalCode) cli.kill('SIGKILL')
    rmSync(dir, { recursive: true, force: true })
    for (let n = 0; n < 60 && !containers(); n++) await wait(50)
    assert.ok(containers())
    assert.equal(
      doctor(['src/cli.js', 'doctor']).reason,
      'local_image_required',
    )
    assert.equal(containers(), '')
    assert.ok(!existsSync(journal))
  }
})

test('reject changed active invocation before npm release', () => {
  const r = inject('active-argv', approved(plan().executionDigest))
  assert.equal(r.status, 2)
  const report = JSON.parse(r.stdout)
  assert.equal(report.reason, 'unsafe_profile')
  assert.equal(report.cleanup, 'confirmed')
  assert.deepEqual(report.runs, [])
  assert.equal(containers(), '')
})

for (const [fault, reason] of [
  ['tamper', 'lifecycle_unproven'],
  ['occupied', 'listener_unattributed'],
]) {
  test('block actual ' + fault + ' in the closed workspace', () => {
    const p = JSON.parse(inject(fault, [...args, '--plan']).stdout)
    const r = inject(fault, approved(p.executionDigest))
    const report = JSON.parse(r.stdout)
    assert.equal(r.status, 2)
    assert.equal(report.reason, reason)
    assert.equal(report.runs.length, 1)
    assert.equal(report.runs[0].install, fault === 'occupied' ? 0 : undefined)
    assert.equal(report.runs[0].samples, undefined)
    assert.equal(report.cleanup, 'confirmed')
    assert.equal(containers(), '')
  })
}

test('reject a changed Podman seccomp profile during planning', () => {
  const dir = mkdtempSync('/tmp/cc-security-')
  try {
    const profile = JSON.parse(
      readFileSync('/usr/share/containers/seccomp.json'),
    )
    for (const rule of profile.syscalls)
      rule.names = rule.names.filter((n) => n !== 'getppid')
    writeFileSync(dir + '/profile.json', JSON.stringify(profile))
    writeFileSync(
      dir + '/containers.conf',
      '[containers]\nseccomp_profile = "' + dir + '/profile.json"\n',
    )
    const r = spawnSync(process.execPath, [...args, '--plan'], {
      env: {
        ...process.env,
        CONTAINERS_CONF_OVERRIDE: dir + '/containers.conf',
      },
    })
    const report = JSON.parse(r.stdout)
    assert.equal(report.reason, 'unsafe_profile')
    assert.equal(report.executionDigest, undefined)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
for (const fault of [
  'wrong-body',
  'wrong-status',
  'wrong-path',
  'wrong-host',
  'npm-install-stdout',
  'npm-install-stderr',
  'npm-start-stdout',
  'npm-start-stderr',
]) {
  test('reject ' + fault + ' in approved trial', () => {
    const p = JSON.parse(inject(fault, [...args, '--plan']).stdout)
    const r = inject(fault, approved(p.executionDigest))
    const report = JSON.parse(r.stdout)
    assert.equal(r.status, 2, report.reason)
    assert.equal(
      report.reason,
      fault.startsWith('npm-') ? 'output_limit' : 'contract_mismatch',
    )
    assert.equal(report.cleanup, 'confirmed')
    assert.equal(report.runs.length, 1)
    assert.equal(containers(), '')
    assert.ok(!existsSync(journal))
  })
}
for (const fault of ['seccomp-bytes', 'seccomp-missing']) {
  test('withhold release for ' + fault, () => {
    const r = inject(fault, approved(plan().executionDigest))
    assert.equal(r.status, 2)
    const report = JSON.parse(r.stdout)
    assert.equal(report.reason, 'unsafe_profile')
    assert.equal(report.runs, undefined)
    assert.equal(containers(), '')
  })
}

test('recover after SIGKILL under a rejected seccomp profile without authorizing execution', () => {
  assert.equal(containers(), '')
  assert.ok(!existsSync(journal))
  const invocation = approved(plan().executionDigest)
  const dir = mkdtempSync('/tmp/cc-restart-')
  let unrelated
  try {
    assert.equal(inject('created').signal, 'SIGKILL')
    const record = JSON.parse(readFileSync(journal))
    assert.equal(record.phase, 'created')
    assert.equal(
      podman('inspect', '--format', '{{.State.Status}}', record.id),
      'created',
    )
    const name = 'cc-m1-' + randomUUID()
    unrelated = podman(
      'create',
      '--name',
      name,
      '--label',
      'io.cleanclone.m1=' + name,
      ...flags,
      image,
      '-e',
      'process.exit(0)',
    )
    writeFileSync(
      dir + '/profile.json',
      readFileSync('/usr/share/containers/seccomp.json'),
    )
    writeFileSync(
      dir + '/containers.conf',
      '[containers]\nseccomp_profile = "' + dir + '/profile.json"\n',
    )
    const env = {
      ...process.env,
      CONTAINERS_CONF_OVERRIDE: dir + '/containers.conf',
    }
    const before = JSON.parse(podman('info', '--format=json'))
    const after = JSON.parse(
      execFileSync('podman', ['--remote=false', 'info', '--format=json'], { env }),
    )
    assert.equal(after.host.security.seccompProfilePath, dir + '/profile.json')
    assert.equal(after.store.graphRoot, before.store.graphRoot)
    assert.equal(after.store.runRoot, before.store.runRoot)
    const restart = spawnSync(process.execPath, invocation, {
      env,
      timeout: 30000,
    })
    assert.equal(restart.status, 2)
    const report = JSON.parse(restart.stdout)
    assert.equal(report.reason, 'unsafe_profile')
    assert.equal(report.runs, undefined)
    assert.equal(report.executionDigest, undefined)
    assert.equal(
      podman('ps', '-a', '--no-trunc', '--filter', 'label=io.cleanclone.m1', '-q'),
      unrelated,
    )
    assert.ok(!existsSync(journal) && !existsSync(journal + '.new'))
    assert.equal(report.cleanup, 'confirmed')
  } finally {
    rmSync(dir, { recursive: true, force: true })
    if (unrelated) podman('rm', unrelated)
    doctor(['src/cli.js', 'doctor'])
    assert.equal(containers(), '')
  }
})

test('retain the crash journal and container when engine identity differs', () => {
  assert.equal(containers(), '')
  assert.ok(!existsSync(journal))
  try {
    assert.equal(inject('created').signal, 'SIGKILL')
    const original = readFileSync(journal)
    const id = containers()
    assert.ok(id)
    const retry = inject('other-store', ['src/cli.js', 'doctor'])
    assert.equal(retry.status, 2)
    const report = JSON.parse(retry.stdout)
    assert.equal(report.reason, 'ownership_uncertain')
    assert.equal(report.cleanup, 'uncertain')
    assert.deepEqual(readFileSync(journal), original)
    assert.equal(containers(), id)
  } finally {
    assert.equal(doctor(['src/cli.js', 'doctor']).cleanup, 'confirmed')
    assert.equal(containers(), '')
    assert.ok(!existsSync(journal))
  }
})
