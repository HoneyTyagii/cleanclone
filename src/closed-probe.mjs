// Concatenated with probe.mjs. The helper alone writes the reviewed template.
async function closedTrial() {
  const repair = !policy
  if (repair) {
    if (
      result.node !== pinned.node ||
      result.npm !== pinned.npm ||
      fs.readdirSync('/tmp').length ||
      fs.readdirSync('.').length
    )
      return false
    fs.writeFileSync('/tmp/ready', '', { flag: 'wx' })
  }
  const end = performance.now() + 10000
  while (!fs.existsSync('/tmp/approved') && performance.now() < end)
    await wait(20)
  if (repair) {
    fs.unlinkSync('/tmp/ready')
    policy = JSON.parse(read('/tmp/approved'))
  } else if (read('/tmp/approved') !== '') return false
  fs.unlinkSync('/tmp/approved')
  const { host, port, timeout, minSpan, samples, path, status, body } =
    policy.contract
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
  const snapshot = (expected = policy.files) => {
    const entries = fs.readdirSync('.', { withFileTypes: true })
    if (entries.some((e) => !e.isFile() || fs.lstatSync(e.name).nlink !== 1))
      return false
    return matches(
      Object.fromEntries(
        entries.map((e) => [e.name, fs.readFileSync(e.name, 'utf8')]),
      ),
      expected,
    )
  }
  for (const [name, bytes] of Object.entries(policy.files))
    fs.writeFileSync(name, bytes, { flag: 'wx' })
  if (!snapshot()) return false
  const pids = () =>
    fs
      .readdirSync('/proc')
      .filter((p) => /^\d+$/.test(p))
      .map(Number)
      .filter((p) => p !== process.pid)
  let errors = ''
  function capture(child) {
    child.stderr.on('data', (chunk) => {
      errors += chunk
    })
    return child
  }
  function stopped(reason, expected = policy.files) {
    result.outcome = reason
    result.emptyTree = pids().length === 0
    result.intact = snapshot(expected)
    return result.emptyTree && result.intact
  }
  const install = capture(launch(policy.install))
  const timer = setTimeout(() => install.kill('SIGKILL'), 60000)
  try {
    await once(install, 'close')
  } finally {
    clearTimeout(timer)
  }
  result.install = install.exitCode
  if (repair && policy.variant === 'generate')
    return (
      result.install === 0 &&
      stopped('generated', {
        ...policy.files,
        'package-lock.json': policy.lock,
      })
    )
  if (
    repair &&
    result.install === 1 &&
    !policy.files['package-lock.json'] &&
    errors.includes('EUSAGE') &&
    errors.includes('package-lock.json')
  )
    return stopped('lock_missing')
  if (result.install !== 0 || !snapshot()) return false
  if (pids().length) return false
  errors = ''
  result.listener = false
  const free = net.createServer()
  free.listen(port, host)
  await once(free, 'listening')
  await new Promise((resolve) => free.close(resolve))
  const started = performance.now()
  const npm = capture(launch(policy.start))
  if (repair) result.launchAttempted = true
  const done = once(npm, 'close')
  if (repair && policy.failure) {
    await done
    result.startExit = npm.exitCode
    const marker =
      policy.failure === 'script_missing'
        ? 'Missing script: "' + policy.start[2] + '"'
        : 'ERR_MODULE_NOT_FOUND'
    delete result.listener
    return (
      npm.exitCode === 1 && errors.includes(marker) && stopped(policy.failure)
    )
  }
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
        read('/proc/' + pid + '/cmdline') ===
          (repair ? 'node\0app.mjs\0' : 'node\0server.cjs\0') &&
        (shell === npm.pid ||
          (identity(shell).start === shellStart &&
            identity(shell).parent === npm.pid &&
            exe(shell) === fs.realpathSync('/bin/sh')))
      )
    }
    const listener = {}
    result.samples = []
    if (repair) result.responses = []
    for (let i = 0; result.samples.length < samples; i++) {
      if (i) await wait(510)
      if (repair && result.samples.length && (npm.exitCode !== null || npm.signalCode)) {
        // The previous GET established ownership before and after reading.
        // Classify only an observed exit with no remaining service or descendants.
        await done
        result.startExit = npm.exitCode
        result.signal = npm.signalCode
        result.listener = true
        return stopped('service_exited')
      }
      if (repair && performance.now() - started >= timeout) {
        result.probeElapsed = Math.floor(performance.now() - started)
        break
      }
      if (!chain()) return false
      if (repair) result.probeAttempted = true
      if (!(await sample(pid, port, listener, policy.contract)) || !chain())
        return false
      const elapsed = Math.floor(performance.now() - started)
      if (repair) {
        const response = result.responses.at(-1)
        response.elapsed = elapsed
        if (response.reason) {
          result.samples = []
          continue
        }
      }
      result.samples.push(elapsed)
    }
    if (
      result.samples.at(-1) >= timeout ||
      (result.samples.length === samples &&
        result.samples.at(-1) - result.samples[0] < minSpan) ||
      (result.samples.length < samples && !(repair && result.probeElapsed >= timeout))
    )
      return false
    if (repair && (!chain() || !owns(pid, port, 0, '0A', listener)))
      return false
    result.listener = true
    process.kill(pid, 'SIGTERM')
    await done
    result.emptyTree = pids().length === 0
    result.intact = snapshot()
    result.startExit = npm.exitCode
    if (repair) {
      result.signal = npm.signalCode
      result.outcome =
        result.samples.length === samples
          ? 'ready'
          : result.responses.at(-1)?.reason || 'readiness_timeout'
      return (
        (npm.signalCode === 'SIGTERM' || npm.exitCode === 143) &&
        result.emptyTree &&
        result.intact
      )
    }
    return result.startExit === 0 && result.emptyTree && result.intact
  } finally {
    if (npm.exitCode === null && !npm.signalCode) npm.kill()
  }
}
