import { createHash } from 'node:crypto'

// Canonical JSON for the plain JSON values used in the reviewed profile.
export function canonical(value) {
  if (typeof value === 'string' && !value.isWellFormed())
    throw new TypeError('Invalid Unicode')
  if (
    value === null ||
    ['string', 'boolean'].includes(typeof value) ||
    Number.isFinite(value)
  )
    return JSON.stringify(value)
  if (Array.isArray(value))
    return '[' + Array.from(value, canonical).join(',') + ']'
  if (
    typeof value !== 'object' ||
    Object.getPrototypeOf(value) !== Object.prototype
  )
    throw new TypeError('Expected JSON data')
  return (
    '{' +
    Object.keys(value)
      .sort()
      .map((k) => canonical(k) + ':' + canonical(value[k]))
      .join(',') +
    '}'
  )
}

export function digest(value) {
  return 'sha256:' + createHash('sha256').update(canonical(value)).digest('hex')
}

export function executionDigest(profile, operation) {
  return digest({ environment: digest(profile), operation })
}
