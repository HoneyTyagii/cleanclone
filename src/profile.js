import { seccompPath } from './security.js'
import { digest } from './manifest.js'

import { limits } from './controls.js'
export { limits, expectedObservation } from './controls.js'
export function conforms(container, image, argv) {
  const h = container.HostConfig
  const tmp = h.Tmpfs ?? {}
  const validMount = (path, size) => {
    const options = tmp[path]?.split(',') ?? []
    return ['rw', 'nosuid', 'nodev', 'noexec', 'size=' + size + 'm'].every(
      (o) => options.includes(o),
    )
  }
  return (
    container.Image === image &&
    Array.isArray(container.Args) &&
    digest([container.Path, ...container.Args]) === digest(argv) &&
    container.Config.WorkingDir === '/work' &&
    !container.EffectiveCaps?.length &&
    !container.BoundingCaps?.length &&
    container.Config.Timeout === 90 &&
    container.Config.User === '1000:1000' &&
    h.NetworkMode === 'none' &&
    h.PidMode === 'private' &&
    h.Privileged === false &&
    h.ReadonlyRootfs === true &&
    h.SecurityOpt?.length === 2 &&
    h.SecurityOpt.includes('no-new-privileges') &&
    h.SecurityOpt.includes('seccomp=' + seccompPath) &&
    container.ProcessLabel?.split(':')[2] === 'container_t' &&
    h.CgroupMode === 'private' &&
    h.UTSMode === 'private' &&
    h.LogConfig?.Type === 'none' &&
    !h.Binds?.length &&
    container.Mounts?.length === 0 &&
    !Object.keys(h.PortBindings ?? {}).length &&
    Object.keys(tmp).length === 2 &&
    validMount('/work', 192) &&
    validMount('/tmp', 32) &&
    h.CpuPeriod > 0 &&
    h.CpuQuota / h.CpuPeriod === limits.cpu &&
    h.Memory === limits.memory &&
    h.MemorySwap === limits.memory &&
    h.PidsLimit === limits.pids
  )
}

export function effective(run) {
  return (
    run.isolated === true &&
    run.restricted === true &&
    run.mounts === true &&
    run.loopbackOnly === true &&
    run.egressDenied === true &&
    run.storage?.temp === true &&
    run.storage.work === true &&
    run.cpuThrottled === true &&
    run.memoryEnforced === true &&
    run.pidDenied === true &&
    digest(run.limits ?? null) === digest(limits)
  )
}
