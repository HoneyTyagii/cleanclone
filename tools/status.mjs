import { appendFileSync } from 'node:fs'

// Only pass fixed messages, reviewed names and locally computed digests.
export function status(message) {
  console.log(message)
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, '- ' + message + '\n')
}
