# CleanClone problem statement

A first-time contributor needs to know whether a fresh checkout can reach the outcome promised by its README. A maintainer needs to know which step failed, why, and whether a small change fixes it. An installation can complete while startup is broken. A listening server can still fail its health check.

CleanClone is an open-source tool proposed for the GeeksforGeeks × OpenAI Build with Codex One-Month Challenge. Its unit of success is a documented contributor task at a specific repository revision.

## What the five examples show

All five READMEs specify Node.js 24, `npm ci`, a launch command and a GET request to `http://127.0.0.1:3210/health` expecting HTTP 200 and `{"ok":true}`. Each manifest declares only the start script, `node app.mjs`. The following are static observations and predictions. No commands from these projects were run.

| Project | File evidence and root cause | Expected consequence and appropriate response |
| --- | --- | --- |
| [already-correct](../examples/already-correct/) | README lines 6–10 agree with package.json line 6 and app.mjs lines 2–10. A lockfile exists. Only the built-in `node:http` is imported. | No apparent blocker. Preserve as a control and withhold any runtime verdict. |
| [missing-lock](../examples/missing-lock/) | README line 6 requires a frozen install. Neither package-lock.json nor npm-shrinkwrap.json exists. | Expect installation to stop even without external dependencies. Recommend generating and reviewing a matching lockfile in a separate copy. |
| [stale-script](../examples/stale-script/) | README line 7 calls `npm run dev`. package.json lines 5–7 define only `start`. | Expect launch to fail. Suggest changing the documented command to `npm start`. |
| [undeclared-import](../examples/undeclared-import/) | app.mjs line 1 imports `cc-demo-absent-module` for side effects. Neither manifest nor lockfile declares it. | A clean install may succeed but module loading should fail absent another resolution source. Confirm intent and package identity before adding or removing anything. |
| [bad-health](../examples/bad-health/) | Same script mismatch as stale-script. Independently, app.mjs lines 3 and 10 encode HTTP 503 and `{"ok":false}`, contradicting README line 10. | Correcting the launch instructions alone leaves a readiness failure. Escalate the behavior discrepancy without weakening the expected response. |

## Limits of the evidence

Four projects have five identifiable discrepancies. The examples share one service design and cannot establish prevalence or time saved. All use the default port only when `PORT` is unset or empty. An override could misdirect the probe. No conflicting Node version is demonstrated and no host incompatibility was measured. See [research](research.md) and [acceptance criteria](success-criteria.md).
