import { readFileSync } from 'node:fs'
import { limits } from './profile.js'

// Run on the host. A private cgroup namespace hides stricter ancestors.
export function hierarchy(
  pid,
  read = (path) => readFileSync(path, 'utf8').trim(),
) {
  try {
    return measure(pid, read)
  } catch {
    return false
  }
}
function measure(pid, read) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false
  const path = read('/proc/' + pid + '/cgroup')
  if (!/^0::\/[^\n]+$/.test(path)) return false
  const parts = path.slice(4).split('/')
  if (parts.some((x) => !x || x === '.' || x === '..')) return false
  const ceiling = {
    cpu: Infinity,
    memory: Infinity,
    swap: Infinity,
    pids: Infinity,
  }
  const limit = (s) =>
    s === 'max' ? Infinity : /^\d+$/.test(s) ? Number(s) : NaN
  while (parts.length) {
    const field = (f) => read('/sys/fs/cgroup/' + parts.join('/') + '/' + f)
    const [quota, period] = field('cpu.max').split(' ')
    if (!(Number(period) > 0)) return false
    ceiling.cpu = Math.min(ceiling.cpu, limit(quota) / Number(period))
    for (const [k, f] of [
      ['memory', 'memory.max'],
      ['swap', 'memory.swap.max'],
      ['pids', 'pids.max'],
    ])
      ceiling[k] = Math.min(ceiling[k], limit(field(f)))
    parts.pop()
  }
  return Object.keys(limits).every((k) => limits[k] === ceiling[k])
}
