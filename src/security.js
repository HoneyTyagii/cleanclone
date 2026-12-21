import { createHash } from 'node:crypto'
import { readFileSync, lstatSync } from 'node:fs'

import { seccompPath } from './controls.js'
export { seccompPath }
// Reviewed worker policy. Changing the rule set requires explicit review.
const approved =
  '039d45b328c334bd5fc58f8cc5c5c6d291676982fd260307a103358d1bfc807a'

export function securityProfile(host) {
  try {
    const security = host.security
    if (
      security.seccompProfilePath !== seccompPath ||
      security.seccompEnabled !== true ||
      security.selinuxEnabled !== true ||
      readFileSync('/sys/fs/selinux/enforce', 'utf8').trim() !== '1'
    )
      return null
    const stat = lstatSync(seccompPath)
    if (!stat.isFile() || stat.uid !== 0 || stat.mode & 0o022) return null
    const hash = createHash('sha256')
      .update(readFileSync(seccompPath))
      .digest('hex')
    if (hash !== approved) return null
    return {
      seccomp: 'sha256:' + hash,
      selinux: 'enforcing',
      label: 'container_t',
      noNewPrivileges: true,
      capabilities: [],
    }
  } catch {
    return null
  }
}
