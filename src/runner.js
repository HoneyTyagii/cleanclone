import { execFile, spawnSync } from 'node:child_process'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'
import * as fs from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { conforms, effective, limits, expectedObservation } from './profile.js'
import { digest, executionDigest } from './manifest.js'

import { policy, matches, reviewedDigest } from './closed.js'
import { securityProfile, seccompPath } from './security.js'
import { hierarchy } from './hierarchy.js'

export class Inconclusive extends Error {}
export class Failed extends Error {}
export class Blocked extends Error {}
const execute = promisify(execFile)
const label = 'io.cleanclone.m1'
const state = join(homedir(), '.cleanclone-m1')
const journal = join(state, 'owner.json')
export const flags = [
  '--pull=never',
  '--network=none',
  '--no-hosts',
  '--http-proxy=false',
  '--user=1000:1000',
  '--cap-drop=ALL',
  '--security-opt=no-new-privileges',
  '--security-opt=seccomp=' + seccompPath,
  '--read-only',
  '--read-only-tmpfs=false',
  '--image-volume=ignore',
  '--memory=512m',
  '--memory-swap=512m',
  '--cpus=1',
  '--pids-limit=128',
  '--tmpfs=/work:rw,size=192m,mode=1777,noexec,nosuid,nodev',
  '--tmpfs=/tmp:rw,size=32m,mode=1777,noexec,nosuid,nodev',
  '--timeout=90',
  '--log-driver=none',
  '--workdir=/work',
  '--env=HOME=/tmp',
  '--env=PATH=/usr/bin:/bin',
  '--stop-timeout=5',
  '--no-healthcheck',
  '--pid=private',
  '--cgroupns=private',
  '--entrypoint=/usr/bin/node',
]

async function podman(args, options = {}) {
  try {
    const { stdout } = await execute('podman', ['--remote=false', ...args], {
      timeout: 15000,
      maxBuffer: 256 * 1024,
      killSignal: 'SIGKILL',
      ...options,
    })
    return stdout.trim()
  } catch (error) {
    if (error.name === 'AbortError') throw new Blocked('cancelled')
    if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER')
      throw new Blocked('output_limit')
    if (error.killed) throw new Blocked('deadline')
    throw new Blocked('podman_' + args[0] + '_failed')
  }
}

export function checkHost({ host, version }) {
  if (
    !host?.security?.rootless ||
    !host.security.seccompEnabled ||
    host.serviceIsRemote !== false ||
    host.cgroupVersion !== 'v2' ||
    !['cpu', 'memory', 'pids'].every((c) => host.cgroupControllers?.includes(c))
  )
    throw new Blocked('unsafe_profile')
  return {
    rootless: true,
    cgroup: host.cgroupVersion,
    controllers: [...host.cgroupControllers].sort(),
    podman: version.Version,
    runtime: host.ociRuntime.name,
    runtimeVersion: host.ociRuntime.version.split('\n')[0],
    kernel: host.kernel,
    os: host.os,
    arch: host.arch,
    selinux: host.security.selinuxEnabled,
  }
}

function persist(record) {
  const dir = fs.openSync(state, 'r')
  try {
    if (record) {
      const tmp = journal + '.new'
      fs.writeFileSync(tmp, JSON.stringify(record), {
        mode: 0o600,
        flush: true,
        flag: 'wx',
      })
      fs.renameSync(tmp, journal)
    } else fs.unlinkSync(journal)
    fs.fsyncSync(dir)
  } finally {
    fs.closeSync(dir)
  }
}

export function owned(record, container) {
  return (
    /^cc-m1-[0-9a-f-]{36}$/.test(record.name) &&
    /^[0-9a-f]{64}$/.test(container.Id) &&
    container.Name === record.name &&
    container.Config.Labels?.[label] === record.name &&
    (!record.id || container.Id === record.id)
  )
}

async function recover(engine) {
  // Only the renamed record can have authorized the next engine operation.
  const tmp = journal + '.new'
  const st = fs.lstatSync(tmp, { throwIfNoEntry: false })
  if (st) {
    if (
      !st.isFile() ||
      st.uid !== process.getuid() ||
      st.nlink !== 1 ||
      st.mode & 0o077
    )
      throw new Blocked('ownership_uncertain')
    fs.unlinkSync(tmp)
    const dir = fs.openSync(state, 'r')
    try {
      fs.fsyncSync(dir)
    } finally {
      fs.closeSync(dir)
    }
  }
  if (!fs.existsSync(journal)) return Boolean(st)
  let record
  try {
    record = JSON.parse(fs.readFileSync(journal, 'utf8'))
  } catch {
    throw new Blocked('ownership_uncertain')
  }
  if (
    !record ||
    !['intent', 'creating', 'created', 'running'].includes(record.phase) ||
    !/^sha256:[a-f0-9]{64}$/.test(record.digest) ||
    (['created', 'running'].includes(record.phase) && !record.id) ||
    (record.id !== undefined && !/^[a-f0-9]{64}$/.test(record.id)) ||
    record?.engine !== engine ||
    !/^cc-m1-[0-9a-f-]{36}$/.test(record.name)
  )
    throw new Blocked('ownership_uncertain')
  const lookup = () =>
    podman([
      'ps',
      '-a',
      '--no-trunc',
      '--filter',
      'label=' + label + '=' + record.name,
      '--format',
      '{{.ID}}',
    ])
  const id = await lookup()
  if (id) {
    if (!/^[0-9a-f]{64}$/.test(id)) throw new Blocked('ownership_uncertain')
    const [container] = JSON.parse(await podman(['container', 'inspect', id]))
    if (!owned(record, container)) throw new Blocked('ownership_uncertain')
    persist({ ...record, id })
    await podman(['rm', '--force', '--time=5', id])
    if (await lookup()) throw new Blocked('cleanup_failed')
  } else if (
    (!record.id && record.phase !== 'intent') ||
    (record.id &&
      (await podman([
        'ps',
        '-a',
        '--no-trunc',
        '--filter',
        'id=' + record.id,
        '-q',
      ])))
  ) {
    throw new Blocked('ownership_uncertain')
  }
  persist(null)
  return true
}

// Only a fixed writer and content hash appear in the process list.
async function transfer(id, input, signal) {
  const bytes = JSON.stringify(input)
  const writer = `
    const fs = require('node:fs')
    const bytes = fs.readFileSync(0, 'utf8')
    const hash = require('node:crypto').createHash('sha256').update(JSON.stringify(bytes)).digest('hex')
    if ('sha256:' + hash !== process.argv[1]) process.exit(1)
    fs.writeFileSync('/tmp/input', bytes, {flag:'wx'})
    fs.renameSync('/tmp/input', '/tmp/approved')
  `
  const pending = execute(
    'podman',
    [
      '--remote=false',
      'exec',
      '-i',
      id,
      '/usr/bin/node',
      '-e',
      writer,
      digest(bytes),
    ],
    { timeout: 10000, maxBuffer: 256 * 1024, killSignal: 'SIGKILL', signal },
  )
  try {
    pending.child.stdin.on('error', () => {})
    pending.child.stdin.end(bytes)
    await pending
  } catch {
    throw new Blocked(signal.aborted ? 'cancelled' : 'transfer_failed')
  }
}

export async function diagnose(image, signal, report, expected, mode, repair) {
  if (
    process.platform !== 'linux' ||
    process.getuid() === 0 ||
    process.env.CONTAINER_HOST ||
    process.env.CONTAINER_CONNECTION
  )
    throw new Blocked('local_rootless_required')
  const info = JSON.parse(await podman(['info', '--format=json']))
  function worker(details) {
    const host = checkHost(details)
    const security = securityProfile(details.host)
    if (!security) throw new Blocked('unsafe_profile')
    return { ...host, security }
  }
  // Recovery requires a known local engine, even when new launches are unsafe.
  if (
    info.host?.security?.rootless !== true ||
    info.host.serviceIsRemote !== false ||
    ![info.store?.graphRoot, info.store?.runRoot].every(
      (root) => typeof root === 'string' && isAbsolute(root),
    )
  )
    throw new Blocked('local_rootless_required')
  const engine = digest([
    process.getuid(),
    info.store.graphRoot,
    info.store.runRoot,
  ])
  fs.mkdirSync(state, { recursive: true, mode: 0o700 })
  const stat = fs.lstatSync(state)
  if (!stat.isDirectory() || stat.uid !== process.getuid() || stat.mode & 0o077)
    throw new Blocked('unsafe_state')
  const lock = fs.openSync(join(state, 'lock'), 'a', 0o600)
  try {
    // flock locks the inherited open file description. Only this supervisor retains it.
    if (
      spawnSync('flock', ['-n', '3'], {
        stdio: ['ignore', 'ignore', 'ignore', lock],
      }).status !== 0
    )
      throw new Blocked('runner_busy')
    try {
      if (await recover(engine)) report.cleanup = 'confirmed'
    } catch (e) {
      report.cleanup = 'uncertain'
      throw new Blocked(
        e.message === 'ownership_uncertain'
          ? 'ownership_uncertain'
          : 'cleanup_failed',
      )
    }
    report.host = worker(info)
    if (!image) throw new Blocked('local_image_required')
    const [meta] = JSON.parse(await podman(['image', 'inspect', image]))
    if (
      Object.keys(meta.Config || {}).length ||
      meta.Id !== image ||
      !/^sha256:[a-f0-9]{64}$/.test(meta.Digest)
    )
      throw new Blocked('image_mismatch')
    const service = fs.readFileSync(
      new URL('./npm-service.cjs', import.meta.url),
      'utf8',
    )
    const closed = mode === '--plan' || mode === '--approve'
    if (closed && digest(policy.files) !== reviewedDigest)
      throw new Blocked('lifecycle_unsupported')
    const readSource = (name) =>
      fs.readFileSync(new URL('./' + name, import.meta.url), 'utf8')
    const selectedFlags = closed ? [...flags, '--hostname=cc-control'] : flags
    const source = closed
      ? (repair ? 'let policy' : 'const policy=' + JSON.stringify(policy)) +
        ';const pinned=' +
        JSON.stringify(expectedObservation) +
        ';' +
        matches.toString() +
        '\n' +
        readSource('probe.mjs') +
        '\n' +
        readSource('closed-probe.mjs')
      : 'const serviceSource=' +
        JSON.stringify(service) +
        ';\n' +
        fs.readFileSync(new URL('./probe.mjs', import.meta.url), 'utf8')
    function buildProfile(
      host,
      imageId,
      manifest,
      invocation,
      helper,
      runtime,
    ) {
      return {
        ...host,
        image: imageId,
        manifest,
        flags: invocation,
        ...(closed
          ? {
              policySpec: repair
                ? { id: 'closed-m3-v1', release: transfer.toString() }
                : policy,
              builds: Object.fromEntries(
                [
                  ...(repair
                    ? [
                        'verify.js',
                        'verify.schema.json',
                        'repair.js',
                        'scan/analyze.js',
                        'scan/javascript.js',
                        'scan/acquire.js',
                        '../package-lock.json',
                      ]
                    : []),
                  'manifest.js',
                  'closed.js',
                  'hierarchy.js',
                  'security.js',
                  'report.js',
                  'doctor.schema.json',
                  'cli.js',
                ].map((file) => [file, digest(readSource(file))]),
              ),
            }
          : {}),
        runner: digest(
          fs.readFileSync(new URL('./runner.js', import.meta.url), 'utf8'),
        ),
        probe: digest(helper),
        policy: 3,
        expectedObservation: runtime,
        limits: runtime.limits,
        rules: digest(
          fs.readFileSync(new URL('./profile.js', import.meta.url), 'utf8'),
        ),
      }
    }
    const profile = buildProfile(
      report.host,
      image,
      meta.Digest,
      selectedFlags,
      source,
      expectedObservation,
    )
    const operation = {
      ...(repair ? { input: repair.input } : {}),
      kind: repair ? 'verify-m3' : closed ? 'closed-m1' : 'synthetic-m1',
      argv: ['/usr/bin/node', '--input-type=module', '-e', source],
    }
    report.environmentDigest = digest(profile)
    report.executionDigest = executionDigest(profile, operation)
    report.image = meta.Digest
    report.profile = profile
    report.runs = []
    if (repair?.environment && repair.environment !== report.environmentDigest)
      throw new Inconclusive('environment_drift')
    if (mode === '--plan') throw new Blocked('approval_required')
    if (closed && !expected) throw new Blocked('approval_invalid')
    if (expected && expected !== report.executionDigest)
      throw new Blocked('approval_invalid')
    for (let i = 0; i < (repair ? 1 : 2); i++) {
      if (signal.aborted) throw new Blocked('cancelled')
      let current, observedProfile
      if (closed) {
        if (executionDigest(profile, operation) !== expected)
          throw new Blocked('approval_invalid')
        current = worker(JSON.parse(await podman(['info', '--format=json'])))
        const [img] = JSON.parse(await podman(['image', 'inspect', image]))
        if (img.Id !== image || img.Digest !== meta.Digest)
          throw new Blocked('unsafe_profile')
        if (digest(current) !== digest(report.host)) {
          if (i || repair?.environment)
            throw new Inconclusive('environment_drift')
          throw new Blocked('profile_mismatch')
        }
      }
      const name = 'cc-m1-' + randomUUID()
      const record = {
        name,
        engine,
        digest: report.executionDigest,
        phase: 'intent',
      }
      persist(record)
      try {
        record.phase = 'creating'
        persist(record)
        record.id = await podman([
          'create',
          '--name',
          name,
          '--label',
          label + '=' + name,
          ...selectedFlags,
          image,
          ...operation.argv.slice(1),
        ])
        record.phase = 'created'
        persist(record)
        const [container] = JSON.parse(
          await podman(['container', 'inspect', record.id]),
        )
        if (
          !owned(record, container) ||
          !conforms(container, image, operation.argv)
        )
          throw new Blocked('unsafe_container')
        if (signal.aborted) throw new Blocked('cancelled')
        if (
          closed &&
          (!container.ProcessLabel?.includes(':container_t:') ||
            digest(container.Config.Env?.toSorted() ?? []) !==
              digest([
                'HOME=/tmp',
                'HOSTNAME=cc-control',
                'PATH=/usr/bin:/bin',
                'container=podman',
              ]) ||
            container.Config.Hostname !== 'cc-control')
        )
          throw new Blocked('unsafe_container')
        const pending = podman(['start', '--attach', record.id], {
          timeout: 90000,
          signal,
        })
        pending.catch(() => {})
        if (closed) {
          let active
          for (let j = 0; j < 50; j++) {
            ;[active] = JSON.parse(
              await podman(['container', 'inspect', record.id]),
            )
            if (active.State.Running) break
            await new Promise((resolve) => setTimeout(resolve, 30))
          }
          if (
            !active.State.Running ||
            !owned(record, active) ||
            !conforms(active, image, operation.argv) ||
            !hierarchy(active.State.Pid)
          )
            throw new Blocked('unsafe_profile')
          // Reconstruct the invocation from the engine, excluding only the
          // random ownership prefix and the separately validated image + argv.
          const command = active.Config.CreateCommand
          if (
            !Array.isArray(command) ||
            command.at(-4) !== image ||
            active.ImageDigest !== meta.Digest ||
            digest(command.slice(-3)) !== digest(active.Args)
          )
            throw new Blocked('unsafe_container')
          observedProfile = buildProfile(
            current,
            active.Image,
            active.ImageDigest,
            command.slice(7, -4),
            active.Args.at(-1),
            expectedObservation,
          )
          if (digest(observedProfile) !== report.environmentDigest)
            throw new Blocked('unsafe_profile')
          const live = worker(
            JSON.parse(await podman(['info', '--format=json'])),
          )
          if (digest(live) !== digest(current))
            throw new Blocked('unsafe_profile')
          persist({ ...record, phase: 'running' })
          if (signal.aborted) throw new Blocked('cancelled')
          if (repair) {
            await podman(
              [
                'exec',
                record.id,
                '/usr/bin/node',
                '-e',
                "const t=setInterval(()=>{if(require('node:fs').existsSync('/tmp/ready'))clearInterval(t)},20)",
              ],
              { signal, timeout: 9000 },
            )
            repair.check()
            if (executionDigest(profile, operation) !== expected)
              throw new Blocked('approval_invalid')
            await transfer(record.id, repair.input, signal)
          } else await podman(['exec', record.id, ...policy.release])
        }
        const output = await pending
        let run
        try {
          run = JSON.parse(output)
        } catch {
          throw new Blocked('probe_incomplete')
        }
        if (!run || typeof run.isolated !== 'boolean')
          throw new Blocked('probe_incomplete')
        report.runs.push(run)
        if (run.error === 'output_limit' || run.error === 'contract_mismatch')
          throw new Blocked(run.error)
        if (closed) {
          const observed = {
            node: run.node,
            npm: run.npm,
            limits: run.limits,
            controls: [
              run.restricted,
              run.mounts,
              run.storage,
              run.loopbackOnly,
              run.egressDenied,
            ],
          }
          if (run.listener === false) throw new Blocked('listener_unattributed')
          if (
            !run.storage?.work ||
            !run.storage.temp ||
            !run.restricted ||
            !run.mounts ||
            !run.loopbackOnly ||
            !run.egressDenied ||
            digest(run.limits ?? null) !== digest(limits)
          )
            throw new Blocked('unsafe_profile')
          if (typeof run.node !== 'string' || typeof run.npm !== 'string')
            throw new Blocked('unsafe_profile')
          if (digest(observed) !== digest(expectedObservation)) {
            if (i || repair?.environment)
              throw new Inconclusive('environment_drift')
            throw new Blocked('profile_mismatch')
          }
          if (repair) {
            report.observedDigest = digest({
              ...observedProfile,
              limits: observed.limits,
              expectedObservation: observed,
            })
            run.observedDigest = report.observedDigest
            if (run.observedDigest !== report.environmentDigest)
              throw new Blocked('profile_mismatch')
            if (run.isolated !== true || run.intact !== true || run.emptyTree !== true)
              throw new Blocked('lifecycle_unproven')
            return
          }
          if (
            run.install !== 0 ||
            run.intact !== true ||
            run.emptyTree !== true ||
            run.startExit !== 0 ||
            !run.isolated ||
            run.listener !== true
          )
            throw new Blocked('lifecycle_unproven')
          if (
            !Array.isArray(run.samples) ||
            run.samples.length !== 3 ||
            !run.samples.every(
              (n, k) =>
                Number.isSafeInteger(n) &&
                n >= 0 &&
                n < 15000 &&
                (!k || n > run.samples[k - 1]),
            ) ||
            run.samples[2] - run.samples[0] < 1000
          )
            throw new Blocked('listener_unattributed')
          report.observedDigest = digest({
            ...observedProfile,
            limits: observed.limits,
            expectedObservation: observed,
          })
          run.observedDigest = report.observedDigest
          if (report.observedDigest !== report.environmentDigest)
            throw new Blocked('profile_mismatch')
          continue
        }
        if (
          run.ready === false ||
          (run.ready === true &&
            (!run.competitorRejected ||
              !run.npmChain ||
              run.attributedSamples !== 3 ||
              !run.wrongOwnerRejected ||
              !(run.spanMs >= 1000 && run.spanMs < 15000)))
        )
          throw new Blocked('listener_unattributed')
        if (run.ready !== true || !effective(run))
          throw new Blocked('unsafe_profile')
        if (!run.briefNpmExited || !run.caughtDenial)
          throw new Blocked('lifecycle_unproven')
        if (!run.hookSuppressionReproduced)
          throw new Failed('synthetic_control_failed')
        const observed = digest({
          controls: [
            run.restricted,
            run.mounts,
            run.storage,
            run.loopbackOnly,
            run.egressDenied,
          ],
          limits: run.limits,
          node: run.node,
          npm: run.npm,
        })
        if (report.observedDigest && report.observedDigest !== observed)
          throw new Inconclusive('environment_drift')
        if (observed !== digest(expectedObservation))
          throw new Blocked('profile_mismatch')
        report.observedDigest = observed
      } finally {
        try {
          await recover(engine)
          report.cleanup = 'confirmed'
        } catch {
          report.cleanup = 'uncertain'
          throw new Blocked('cleanup_failed')
        }
      }
    }
    if (closed) return
    throw new Blocked('lifecycle_unproven')
  } finally {
    fs.closeSync(lock)
  }
}
