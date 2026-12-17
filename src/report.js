import Ajv from 'ajv/dist/2020.js'
import schema from './doctor.schema.json' with { type: 'json' }
import { digest } from './manifest.js'
import { policy } from './closed.js'

const validate = new Ajv().compile(schema)
export function consistent(report, approval) {
  if (!validate(report)) return false
  if (report.verdict !== 'feasible') return true
  const { profile, environmentDigest } = report
  if (
    report.executionDigest !== approval ||
    digest(profile) !== environmentDigest ||
    report.observedDigest !== environmentDigest ||
    profile.manifest !== report.image ||
    !profile.policySpec ||
    digest(profile.policySpec) !== digest(policy) ||
    !Object.entries(report.host).every(
      ([key, value]) =>
        Object.hasOwn(profile, key) && digest(profile[key]) === digest(value),
    )
  )
    return false
  return report.runs.every((run) => {
    const [first, second, last] = run.samples
    return (
      run.observedDigest === environmentDigest &&
      first < second &&
      second < last &&
      last - first >= policy.contract.minSpan &&
      last < policy.contract.timeout
    )
  })
}
