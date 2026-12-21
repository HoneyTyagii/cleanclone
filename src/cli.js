#!/usr/bin/env node
import { consistent } from './report.js'
import { readFileSync } from 'node:fs'
import { Blocked, Failed, Inconclusive, diagnose } from './runner.js'
const { version } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url)),
)
const help = `CleanClone ${version}
Usage: cleanclone doctor [--image LOCAL_SHA256_ID [--expect sha256:DIGEST | --plan | --approve sha256:DIGEST]]
       cleanclone verify DIRECTORY --image LOCAL_SHA256_ID (--plan | --trust DIGEST [--generate DIGEST] [--approve DIGEST])
       cleanclone scan DIRECTORY|https://github.com/OWNER/REPO [--ref REF] [--target-node VERSION] [--target-npm VERSION] [--out DIR] [--json]
       cleanclone report FILE.json
       cleanclone --help | --version
Inspect rootless Podman and optionally run only the built-in synthetic M1 probe.
The image must be a trusted local Node 24 image. Results are JSON.
Exit 0 success, 1 failed check, 2 blocked or inconclusive, 3 usage or internal error.`
const [command, flag, image, ...extra] = process.argv.slice(2)
const report = { schemaVersion: 1, mode: 'doctor', version }
function finish(verdict, reason, exitCode) {
  const output = { ...report, verdict, reason, exitCode }
  if (!consistent(output, extra[1])) {
    console.log(
      JSON.stringify({
        schemaVersion: 1,
        version,
        mode: 'doctor',
        verdict: 'blocked',
        reason: 'inconsistent_evidence',
        exitCode: 2,
      }),
    )
    process.exitCode = 2
    return
  }
  console.log(JSON.stringify(output))
  process.exitCode = exitCode
}
if (command === 'report') {
  const { renderFile } = await import('./dashboard/render.js')
  process.exitCode = await renderFile(process.argv.slice(3))
} else if (command === 'verify') {
  const { verify } = await import('./verify.js')
  process.exitCode = await verify(process.argv.slice(3))
} else if (command === 'scan') {
  const { scan } = await import('./scan/index.js')
  process.exitCode = await scan(process.argv.slice(3))
} else if (
  flag === undefined &&
  ['--help', '-h', '--version', '-v', undefined].includes(command)
) {
  console.log(['--version', '-v'].includes(command) ? version : help)
} else if (
  command !== 'doctor' ||
  (extra.length &&
    !(extra.length === 1 && extra[0] === '--plan') &&
    (extra.length !== 2 ||
      !['--expect', '--approve'].includes(extra[0]) ||
      !/^sha256:[a-f0-9]{64}$/.test(extra[1]))) ||
  (flag !== undefined &&
    (flag !== '--image' || !/^(sha256:)?[a-f0-9]{64}$/.test(image)))
) {
  finish('error', 'invalid_arguments', 3)
} else if (process.versions.node.split('.')[0] !== '24') {
  finish('blocked', 'node_24_required', 2)
} else {
  const control = new AbortController()
  for (const sig of ['SIGINT', 'SIGTERM'])
    process.on(sig, () => control.abort())
  try {
    await diagnose(
      image?.replace(/^sha256:/, ''),
      control.signal,
      report,
      extra[1],
      extra[0],
    )
    finish('feasible', 'closed_control_passed', 0)
  } catch (error) {
    if (error instanceof Failed) finish('failed', error.message, 1)
    else if (error instanceof Inconclusive)
      finish('inconclusive', error.message, 2)
    else if (error instanceof Blocked) finish('blocked', error.message, 2)
    else finish('error', 'internal_error', 3)
  }
}
