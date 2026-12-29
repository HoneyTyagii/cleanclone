import { parentPort, workerData } from 'node:worker_threads'
import { local, remote, IntakeError } from './acquire.js'
import { analyze } from './analyze.js'

const { input, github, ref, target } = workerData
let source
try {
  const snapshot = github
    ? await remote(input, ref, fetch, (provenance) =>
        parentPort.postMessage({ provenance }),
      )
    : local(input)
  source = snapshot.source
  parentPort.postMessage({ source, ...analyze(snapshot, target) })
} catch (error) {
  parentPort.postMessage({
    source: source ?? error.source,
    networkFailure: error.networkFailure,
    error:
      error instanceof IntakeError
        ? error.message
        : source
          ? 'analysis_failed'
          : 'acquisition_failed',
  })
}
