import { createHash } from 'node:crypto'

import { operationDigest, operationPlan } from './operation.js'
import { canonical } from './canonical.js'
export { canonical }

export function digest(value) {
  return 'sha256:' + createHash('sha256').update(canonical(value)).digest('hex')
}

export function executionDigest(profile, operation) {
  if (operation.kind === 'verify-m3') {
    const { input, argv } = operation
    // Never release an input containing fields outside the digest format.
    const keys = [
      'variant',
      'sourceDigest',
      'failure',
      'patchDigest',
      'files',
      'contract',
      'install',
      'start',
      'lock',
    ]
    if (Object.keys(input).some((key) => !keys.includes(key)))
      throw new TypeError('Unbound operation input')
    const { variant, sourceDigest, failure, patchDigest } = input
    return operationDigest(
      digest(profile),
      variant,
      sourceDigest,
      failure,
      patchDigest,
      operationPlan(input, digest(argv), digest),
      digest,
    )
  }
  return digest({ environment: digest(profile), operation })
}
