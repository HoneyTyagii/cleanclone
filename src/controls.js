// Independent expectations for the synthetic worker, separate from the CLI flags.
export const limits = { cpu: 1, memory: 536870912, swap: 0, pids: 128 }
// Reviewed local scratch runtime. A different toolchain needs a new profile.
export const expectedObservation = {
  controls: [true, true, { work: true, temp: true }, true, true],
  limits,
  node: 'v24.22.3',
  npm: '11.19.1',
}
export const seccompPath = '/usr/share/containers/seccomp.json'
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
