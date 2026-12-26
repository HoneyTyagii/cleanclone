# CleanClone

[![Main branch checks](https://github.com/HoneyTyagii/cleanclone/actions/workflows/ci.yml/badge.svg?branch=main&event=push)](https://github.com/HoneyTyagii/cleanclone/actions/workflows/ci.yml)
[![Manual public snapshot smoke](https://github.com/HoneyTyagii/cleanclone/actions/workflows/smoke.yml/badge.svg?branch=main)](https://github.com/HoneyTyagii/cleanclone/actions/workflows/smoke.yml)

**Would a new contributor get a working service by following your README?** CleanClone checks Node.js setup instructions against the files in a local project or public GitHub snapshot. It points to the failing step, explains the evidence and suggests a correction.

For a [restricted local service](#local-repair-verification), CleanClone can reproduce the failure and test an approved change twice in fresh rootless containers. A server that starts but returns HTTP 503 still fails.

[Quick start](#quick-start) · [60-second walkthrough](docs/release-readiness.md#60-second-walkthrough) · [Security model](docs/security-model.md) · [Release status](docs/release-readiness.md)

![Recorded broken startup showing the failed baseline, two clean passes and the one-line README diff](docs/screenshots/m4-desktop.png)

[Tablet view](docs/screenshots/m4-tablet.png) · [Mobile view](docs/screenshots/m4-mobile.png) · [Original recording](demo/stale-script.json)

## Quick start

**Have the prepared demo?** Open `index.html` directly in a browser. Select **Guided demo** on **Broken startup**. The five recorded examples work offline, with no install or server.

**From source**, use Linux with Node.js 24 and npm 11. From the CleanClone directory, install the tool's locked dependencies and build the viewer.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
node src/cli.js scan examples/already-correct
```

Open `dist/index.html`. The scan prints `scan | complete | scan_complete | 4 files` and a snapshot digest. Static checks require no container engine. For a live example of a broken instruction, run the following commands individually. The scan intentionally exits **1**.

```sh
node src/cli.js scan examples/stale-script --out ../cleanclone-scan
node src/cli.js report ../cleanclone-scan/report.json
```

Open `../cleanclone-scan/report.html`. The scanner's diagnostic reads

```text
blocker [confirmed] script_missing README.md:7 — Undefined script dev. Check npm start against the intended service.
```

### One line, two clean runs

The README asks for a script that the manifest never defines. The [recorded proposal](demo/stale-script.json) uses the existing start script.

```diff
 npm ci
-npm run dev
+npm start
```

The original launch exited 1. After approval, both clean copies returned HTTP 200 with `{"ok":true}` at `GET http://127.0.0.1:3210/health`. Each sustained three attributed responses spanning at least one second. The original files stayed intact.

| Recorded scenario | What to inspect |
| --- | --- |
| Broken startup | Compare the failed baseline with both successful repair runs. |
| Healthy repository | Two original passes, zero edits. |
| Missing lockfile | Installation fails. Generation and replay each need separate approval. |
| Undeclared dependency | Launch fails. A maintainer must identify the package. |
| Failed HTTP readiness | The same launch correction exposes two HTTP 503 failures. |

## Static analysis

```sh
node src/cli.js --help
node src/cli.js scan examples/bad-health --json
node src/cli.js scan examples/already-correct --target-node 22 --target-npm 11
node src/cli.js scan https://github.com/octocat/Hello-World --ref 7fd1a60b01f91b314f59955a4e4d4e80d8edf11d
```

The final example resolves a public README-only repository and returns incomplete coverage. GitHub access is unauthenticated and static only. CleanClone reads bounded snapshots without installing target packages or executing repository commands.

The scanner targets a single npm package. It checks README commands, npm v2/v3 locks, direct JavaScript imports, runtime constraints, environment names and simple HTTP contracts. Workspaces, generated configuration, complex loaders and ambiguous commands can produce incomplete results. See [analysis limits](docs/m2-analysis.md).

| Exit | Scan | Verification |
| --- | --- | --- |
| 0 | Complete with no blockers | Verified |
| 1 | Confirmed blockers | Failed, including manual review |
| 2 | Incomplete, even if blockers were found | Blocked or inconclusive |
| 3 | Invalid arguments or internal failure | Invalid arguments or internal failure |

## Explore a report offline

Scans write private JSON outside the input and print the path on stderr. Use `--json` for JSON stdout or `--out` with a new directory under an existing parent. The `report` command writes HTML alongside its JSON input and refuses overwrites.

**Import JSON** reads a local scan, doctor or verification report. **Export** downloads the filtered JSON or a standalone HTML view. Imports undergo consistency checks. They carry no proof of origin. Review paths, names and evidence before sharing. [Dashboard and historical report limitations](docs/m4-dashboard.md)

## Architecture

```mermaid
flowchart LR
  G[Public GitHub SHA] --> S[Bounded snapshot]
  L[Local directory] --> S
  S --> A[Static checks]
  A --> J[JSON report]
  L --> P[Eligibility and approval]
  P --> V[Rootless Podman]
  V --> J
  J --> H[Offline dashboard]
```

### Local repair verification

Only trusted local snapshots matching the [closed M3 template](docs/m3-verification.md) qualify. It admits a private dependency-free npm package, a fixed loopback service, one exact setup sequence and a frozen GET contract. Extra files such as Git metadata, custom code, hooks and other dependency graphs block verification. General repository execution remains outside this profile.

```mermaid
sequenceDiagram
  actor M as Maintainer
  participant C as CleanClone
  participant W as Isolated worker
  M->>C: Approve baseline plan
  C->>W: Reproduce original failure
  W-->>C: Failure and cleanup evidence
  C-->>M: Minimal diff and candidate plan
  M->>C: Approve exact correction
  loop Two independent copies
    C->>W: Install, launch and probe
    W-->>C: Listener, response and cleanup evidence
  end
  C-->>M: Verdict against original contract
```

After [worker setup](#m1-local-setup), run each step separately. Review the source, image, worker, commands and contract before setting `baseline` to `plans.baseline.executionDigest`. Review the reproduced failure, `candidate.diff` and execution plan before setting `candidate` to `plans.candidate.executionDigest`. Include the `sha256:` prefixes.

```sh
node src/cli.js verify examples/stale-script --image "$probe_image" --plan
node src/cli.js verify examples/stale-script --image "$probe_image" --trust "$baseline"
node src/cli.js verify examples/stale-script --image "$probe_image" --trust "$baseline" --approve "$candidate"
```

Each invocation prints JSON and rebuilds the evidence. Changed inputs require fresh review. Missing locks block by default and require [separate offline generation approval](docs/m3-verification.md#local-workflow). Never pipe an observed digest directly into an approval command.

## M1 local setup

Use a dedicated Linux worker with local rootless Podman, cgroup v2 CPU, memory and PID delegation, enforcing SELinux, the [pinned seccomp policy](src/security.js) and util-linux flock. The reviewed image uses Node v24.22.3 and npm 11.19.1. Containers run without external networking on a read-only root with bounded temporary storage, one CPU, 512 MiB memory, 128 PIDs and a 90-second engine deadline.

### Synthetic isolation checks

Inspect [the image helper](tools/probe-image.sh) and its inputs first. It uses Bash, GNU tar and ldd to import the system runtime, npm, shell and libraries into local Podman storage. Each build can produce a different ID.

```sh
node src/cli.js doctor
probe_image=$(bash tools/probe-image.sh)
node src/cli.js doctor --image "$probe_image"
```

The first command reports prerequisites and exits 2. The last intentionally reproduces a skipped lifecycle hook and should return `lifecycle_unproven` with exit 2.

### Closed lifecycle control

```sh
node src/cli.js doctor --image "$probe_image" --plan
node src/cli.js doctor --image "$probe_image" --approve "$reviewed_digest"
```

Stop after planning. Independently review the worker, commands, package bytes and contract before setting `reviewed_digest` from the plan. A feasible result covers only this synthetic control. [Isolation experiments](docs/m1-feasibility.md)

## Automated checks

```sh
npm run check
npm run coverage
npm run build
npm run test:browser
npm audit --audit-level=high --include=dev
```

Use a Git checkout for `check`. Coverage includes the `npm test` suite. Browser tests need Chrome or Playwright Chromium. The manual `npm run test:smoke` needs GitHub access. On a reviewed worker with a private IPv4 interface, run `CLEANCLONE_TEST_IMAGE="$probe_image" npm run test:integration` serially. It exercises resource exhaustion inside containers, failure recovery and controlled network denial. Allow several minutes.

The [M5 baseline](docs/m5-testing-automation.md) passed 273 local tests including 69 Podman tests. [Main CI](https://github.com/HoneyTyagii/cleanclone/actions/runs/51081802040) passed 204 hosted tests. The [Stage 4 retest](docs/system-test-report.md#corrected-measurements) passed 302 locally and 229 on each hosted run. Hosted inventory reports trusted verification blocked. See the [independent review and corrections](docs/independent-review.md#stage-5-resolution-matrix) and [release requirements](docs/release-readiness.md).

## Troubleshooting

| Symptom | Next step |
| --- | --- |
| Report creation fails | Choose an unused output path outside the snapshot. Check permissions. |
| Incomplete scan | Read uncertain findings. Check file limits, unsupported structures and GitHub rate limits. |
| Approval required or profile drift | Inspect the new plan. Restore the reviewed worker or obtain fresh approval. Keep all controls enabled. |
| Cleanup uncertain | Stop retries, preserve the ownership journal and follow [recovery guidance](docs/security-model.md#serialized-recovery). |
| Dashboard opens blank | Rebuild and open the original HTML. Rewriting inline assets can invalidate CSP hashes. |

## Release status

Local preview only. The project license and independent release qualification are pending. See the [release notes](docs/release-notes.md), [changelog](CHANGELOG.md) and [third-party notices](THIRD_PARTY_NOTICES.md).
