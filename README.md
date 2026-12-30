# CleanClone

[![Main branch checks](https://github.com/HoneyTyagii/cleanclone/actions/workflows/ci.yml/badge.svg?branch=main&event=push)](https://github.com/HoneyTyagii/cleanclone/actions/workflows/ci.yml)

**CleanClone finds broken Node.js setup instructions before a new contributor hits them.** Scan a local project or a public GitHub revision to see which README step conflicts with the code, where to look and what to change.

**[Live Interactive Demo](https://cleanclone.vercel.app/)** · Choose **Guided demo** on **Broken startup** to see the failed command, one-line fix and two clean runs. The browser replays five recorded examples. Use the CLI to analyze your own project.

For a [restricted local service](#local-repair-verification), CleanClone reproduces the failure and tests an approved repair in two fresh rootless containers. Both must meet the original HTTP contract. Public repositories receive static analysis only.

[Quick start](#quick-start) · [60-second walkthrough](docs/release-readiness.md#60-second-walkthrough) · [CLI and JSON reference](docs/architecture.md#cli-reference) · [Security model](docs/security-model.md) · [Test evidence](docs/release-readiness.md#stage-5-results)

![Recorded broken startup showing the failed baseline, two clean passes and the one-line README diff](docs/screenshots/m4-desktop.png)

[Tablet view](docs/screenshots/m4-tablet.png) · [Mobile view](docs/screenshots/m4-mobile.png) · [Original recording](demo/stale-script.json)

## Quick start

**Have the prepared demo?** Open `index.html` directly in a browser. Select **Guided demo** on **Broken startup**. The five recorded examples work offline, with no install or server.

**From source**, use Linux with Node.js 24 and npm 11. Start in the extracted `cleanclone/` directory or clone the repository first.

```sh
git clone https://github.com/HoneyTyagii/cleanclone.git
cd cleanclone
```

Install CleanClone’s locked dependencies and build the viewer.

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

Open `../cleanclone-scan/report.html`. The output directory must not already exist. If you repeat the walkthrough, use a new sibling directory (for example, `../cleanclone-scan-2`) in both commands rather than deleting or overwriting earlier evidence. The scanner's diagnostic reads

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

The original launch exited 1. After approval, each clean copy returned three HTTP 200 responses with `{"ok":true}` at `GET http://127.0.0.1:3210/health`. The probes identified the service as the listener and spanned 1,040 ms and 1,034 ms respectively. Both runs confirmed cleanup. The checkout stayed intact.

**What if the service starts but fails its health check?** In the [failed recording](demo/bad-health.json), the same command change let the service launch. Each fresh run returned 29 HTTP 503 responses. CleanClone rejected the repair with `status_mismatch`.

![First four attributed 503 responses in the failed service’s first repair run](docs/screenshots/http-503.png)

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

Run the examples separately. Both local scans exit 1. The first finds a broken launch and a health mismatch. The second reports `node_conflict` because the README specifies Node 24. The pinned public repository contains only a README and returns incomplete coverage (exit 2). GitHub access is unauthenticated and static only. CleanClone reads bounded snapshots without installing target packages or executing repository commands.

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

Use a Git checkout for `check`. Coverage includes the `npm test` suite. The full browser suite needs Chrome for the production monitor controls. Run `npm run test:smoke` with GitHub access. See [automation](docs/automation.md) for production monitoring, pinned scans, release rehearsals and dependency updates. On a reviewed worker with a private IPv4 interface, run `CLEANCLONE_TEST_IMAGE="$probe_image" npm run test:integration` serially. It exercises resource exhaustion inside containers, failure recovery and controlled network denial. Allow several minutes.

At the [Stage 5 merge](https://github.com/HoneyTyagii/cleanclone/pull/9), **388 local tests passed** including 73 rootless Podman tests. [Main CI](https://github.com/HoneyTyagii/cleanclone/actions/runs/51900883775) passed **315 tests** and reported trusted execution blocked. The hosted count overlaps the local total. See [coverage, replay results and exclusions](docs/release-readiness.md#stage-5-results) and [contribution guidelines](AGENTS.md).

## Troubleshooting

| Symptom | Next step |
| --- | --- |
| Report creation fails | Choose an unused output path outside the snapshot. Check permissions. |
| Incomplete scan | Read uncertain findings. Check file limits, unsupported structures and GitHub rate limits. |
| Approval required or profile drift | Inspect the new plan. Restore the reviewed worker or obtain fresh approval. Keep all controls enabled. |
| Cleanup uncertain | Stop retries, preserve the ownership journal and follow [recovery guidance](docs/security-model.md#serialized-recovery). |
| Dashboard opens blank | Rebuild and open the original HTML. Rewriting inline assets can invalidate CSP hashes. |

## Release status

The project license and independent release qualification are pending. See the [shipping and rollback guide](docs/shipping.md), [release notes](docs/release-notes.md), [changelog](CHANGELOG.md) and [third-party notices](THIRD_PARTY_NOTICES.md).
