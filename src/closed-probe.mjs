// Concatenated with probe.mjs. The helper alone writes the reviewed template.
async function closedTrial() {
  const { host, port, timeout, minSpan, samples, path, status, body } =
    policy.contract
  const end = performance.now() + 10000
  while (!fs.existsSync('/tmp/approved') && performance.now() < end)
    await wait(20)
  if (read('/tmp/approved') !== '') return false
  fs.unlinkSync('/tmp/approved')
  if (
    host !== '127.0.0.1' ||
    port !== 3210 ||
    !/^\/[a-zA-Z0-9/_-]+$/.test(path) ||
    !Number.isInteger(status) ||
    status < 200 ||
    status > 299 ||
    typeof body !== 'string' ||
    samples !== 3 ||
    timeout !== 15000 ||
    minSpan !== 1000
  ) {
    result.error = 'contract_mismatch'
    return false
  }

  if (
    result.node !== pinned.node ||
    result.npm !== pinned.npm ||
    process.cwd() !== '/work' ||
    fs.readdirSync('.').length ||
    fs.readdirSync('/tmp').length ||
    !matches(process.env, {
      HOME: '/tmp',
      PATH: '/usr/bin:/bin',
      container: 'podman',
      HOSTNAME: 'cc-control',
    })
  )
    return false
  const snapshot = () => {
    const entries = fs.readdirSync('.', { withFileTypes: true })
    if (entries.some((e) => !e.isFile() || fs.lstatSync(e.name).nlink !== 1))
      return false
    return matches(
      Object.fromEntries(
        entries.map((e) => [e.name, fs.readFileSync(e.name, 'utf8')]),
      ),
      policy.files,
    )
  }
  for (const [name, bytes] of Object.entries(policy.files))
    fs.writeFileSync(name, bytes, { flag: 'wx' })
  if (!snapshot()) return false
  const install = launch(policy.install)
  const timer = setTimeout(() => install.kill('SIGKILL'), 60000)
  try {
    await once(install, 'close')
  } finally {
    clearTimeout(timer)
  }
  result.install = install.exitCode
  if (result.install !== 0 || !snapshot()) return false
  const pids = () =>
    fs
      .readdirSync('/proc')
      .filter((p) => /^\d+$/.test(p))
      .map(Number)
      .filter((p) => p !== process.pid)
  if (pids().length) return false
  result.listener = false
  const free = net.createServer()
  free.listen(port, host)
  await once(free, 'listening')
  await new Promise((resolve) => free.close(resolve))
  const started = performance.now()
  const npm = launch(policy.start)
  const done = once(npm, 'close')
  try {
    const launcher = identity(npm.pid)
    let pid
    while (performance.now() - started < timeout && npm.exitCode === null) {
      const listeners = pids().filter((p) => owns(p, port, 0, '0A'))
      if (listeners.length === 1) {
        pid = listeners[0]
        break
      }
      await wait(30)
    }
    if (!pid) return false
    const service = identity(pid)
    const shell = service.parent
    const shellStart = identity(shell).start
    const exe = (p) => fs.readlinkSync('/proc/' + p + '/exe')
    function chain() {
      const current = identity(pid)
      const allowed = new Set([npm.pid, pid, shell])
      const active = pids()
      return (
        pid !== npm.pid &&
        active.length === allowed.size &&
        active.every((p) => allowed.has(p)) &&
        identity(npm.pid).start === launcher.start &&
        launcher.parent === process.pid &&
        exe(npm.pid) === process.execPath &&
        npm.exitCode === null &&
        npm.signalCode === null &&
        current.start === service.start &&
        current.parent === shell &&
        exe(pid) === process.execPath &&
        read('/proc/' + pid + '/cmdline') === 'node\0server.cjs\0' &&
        (shell === npm.pid ||
          (identity(shell).start === shellStart &&
            identity(shell).parent === npm.pid &&
            exe(shell) === fs.realpathSync('/bin/sh')))
      )
    }
    const listener = {}
    result.samples = []
    for (let i = 0; i < samples; i++) {
      if (i) await wait(510)
      if (
        !chain() ||
        !(await sample(pid, port, listener, policy.contract)) ||
        !chain()
      )
        return false
      result.samples.push(Math.floor(performance.now() - started))
    }
    if (
      result.samples.at(-1) >= timeout ||
      result.samples.at(-1) - result.samples[0] < minSpan
    )
      return false
    result.listener = true
    process.kill(pid, 'SIGTERM')
    await done
    result.emptyTree = pids().length === 0
    result.intact = snapshot()
    result.startExit = npm.exitCode
    return result.startExit === 0 && result.emptyTree && result.intact
  } finally {
    if (npm.exitCode === null && !npm.signalCode) npm.kill()
  }
}
