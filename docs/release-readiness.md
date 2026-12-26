# CleanClone release readiness

**Engineering preview.** CleanClone checks whether someone following a Node.js README can reach the promised response. A contributor gets a file, line and next step. A maintainer gets a reviewable diff and, for an eligible local service, evidence from the original failure and two independent replays.

The README defines the success condition before any repair. A one-line fix may make a process start while its endpoint still fails. CleanClone keeps the original check, ties responses to the service and rejects conflicting instructions before approval. The narrow local template preserves npm lifecycle behavior and excludes arbitrary delegation. Public GitHub analysis stays static. [Design trade-offs](technical-decisions.md) · [Execution limits](m3-verification.md)

## 60-second walkthrough

Open `dist/index.html` after the [quick start](../README.md#quick-start), or open the prepared `index.html` offline. Start on **Broken startup**. The [recordings](m4-dashboard.md#demo-and-evidence) come from 19 December 2026. The viewer performs no live execution.

| Time | On screen | Say |
| --- | --- | --- |
| 0–10 s | Open **Guided demo**. | “CleanClone checks the setup a contributor actually follows. In this recording the README calls a missing dev script.” |
| 10–22 s | Choose **Next** for **Proposed repair**. | “The project already defines start. Change one README line. Approval binds that exact patch to the reviewed source and worker.” |
| 22–36 s | Advance through **Repair run 1** and **Repair run 2**. | “Each copy starts clean. Both get three matching HTTP 200 responses from the service, check the JSON and confirm cleanup.” |
| 36–44 s | Show **Final verdict** and choose **Finish**. | “The second run shows the fix works without leftovers from the first.” |
| 44–60 s | Select **Failed HTTP readiness** → **Verification**. Expand **Repair run 1** and scroll to **HTTP responses**. | “Same fix, different result. The service starts, but both runs return 503. CleanClone rejects the repair because the README promised 200.” |

## Stage 5 results

The [merged revision](https://github.com/HoneyTyagii/cleanclone/commit/b89b5cd9015499f72e7271cd6426c6999d0990fd) preserves the tested [PR #9](https://github.com/HoneyTyagii/cleanclone/pull/9) tree. The first checksum guard detected a parser edit during integration testing. The final rerun checked SHA-256 for all 112 tracked files before and after the suites and again on merged main. All matched.

| Measurement | Local | [PR CI](https://github.com/HoneyTyagii/cleanclone/actions/runs/51729478083) | [Main CI](https://github.com/HoneyTyagii/cleanclone/actions/runs/51900883775) |
| --- | ---: | ---: | ---: |
| Ordinary tests | 294 | 294 | 294 |
| Offline browser | 21 | 21 | 21 |
| Rootless Podman | 73 | Blocked | Blocked |
| Passed per run | **388** | **315** | **315** |

Each suite recorded zero failures, skips and cancellations. Hosted inventory inspected prerequisites only. The [local coverage run](independent-review.md#a1-follow-up-after-independent-acceptance) measured 82.24% lines, 88.30% branches and 88.85% functions. Main CI measured 82.24%, 88.24% and 88.85% respectively. The denominator covers loaded `src/**/*.js` in the ordinary suite. Unloaded files, other extensions, Podman and browser suites are excluded.

- **Replay evidence.** Three local rounds across five fixtures yielded 15 evaluations and 39 distinct attempts in the final reports. All confirmed cleanup. Eighteen ready attempts sustained the required responses for 1,033–1,040 ms. Each of six failed repair attempts recorded 29 HTTP 503s. The offline demo is a separate earlier recording of one round.
- **Review history.** [Stage 4](system-test-report.md#stage-4-corrections-and-retest) corrected module resolution, JSON imports, runtime false positives and Boolean exports. The [nine Stage 5 findings](independent-review.md#stage-5-resolution-matrix) included impossible timelines and sensitive filenames. A [follow-up correction](https://github.com/HoneyTyagii/cleanclone/commit/104547d64df95bf554a3b7a0bcf3fd87fb76ef12) caught cross-paragraph alternatives and negation that still produced approval plans. Both reproductions now yield `health_ambiguous`, zero attempts and no approval digest.
- **Distribution.** Two builds on merged main produced identical source archives, HTML and checksum lists. Documentation changes affect the source checksum. [Rebuild from the intended revision](#reproduce-the-rehearsal) before comparison. Independent [qualification](#independent-release-qualification) is pending.

## Engineering evidence

### Historical M6 rehearsal

The following measurements through **Distribution rehearsal** describe the local M6 preview on 22 December 2026, based on M5 merge `4afce53` plus the M6 working changes.

Measured on Linux with Node 24.22.3, npm 11.19.1, Chrome 157 and rootless Podman 6.2.1. See the [original criteria](success-criteria.md), [M5 regression map](m5-testing-automation.md#requirements-and-regressions) and [review history](review-resolution.md).

| Requirement | Check and result |
| --- | --- |
| F1–F4 · acquisition and diagnostics | All 19 original files match the discovery tree. Five scans found the five expected blockers and zero extras. Runtime compatibility, snapshot containment, tar hierarchy, lock semantics, import resolution, README ambiguity, environment privacy and unsupported cases are covered by [scanner tests](../tests/scan.test.js). |
| F5 · evidence | CLI, JSON and offline HTML checks cover exit codes, contradictory reports, sensitive paths, LF/CRLF patches and export round trips. Five demo fingerprints match the source fixtures. |
| F6 · minimal changes | The stale script repair replaces one line. The missing lock requires separate generation and patch grants. No automatic dependency choice. [Repair tests](../tests/verify.test.js) |
| F7 · isolation | Enforcing SELinux, seccomp and cgroup v2 active. [Podman tests](../tests/podman.integration.js) cover effective limits, output floods, crash windows and ownership recovery. Final inspection found zero managed containers, volumes, recovery journals or evaluation directories. The lock remains reusable. |
| F8 · verdicts | [Replay tests](../tests/verify.integration.js) cover sustained attributed responses, failed and mixed runs, drift, cleanup and all five workflows. This local round recorded 13 distinct final-report attempts with confirmed cleanup. Three independent release rounds are still required. |

| Local command | Result |
| --- | --- |
| `npm run coverage` | 188 passed. Loaded source JS measured 79.61% lines, 86.36% branches and 86.46% functions. Browser, container and unloaded files are outside this measurement. |
| `npm run test:integration` with reviewed test image | 69 passed together in 377.56 seconds |
| `npm run test:browser` | 19 passed offline |
| Total | 276 passed, zero failed, skipped or cancelled. Includes 273 previous tests and three packaging regressions. |
| `npm run test:smoke` | Pinned public snapshot matched. Expected incomplete analysis, zero executions. |
| `npm audit --include=dev --audit-level=high` | Zero reported vulnerabilities at rehearsal time |

The new tests cover embedded licenses, repeatable archive contents and rendering from a path with spaces. The first clean build in a spaced path failed because esbuild received a URL-encoded path. The renderer now supplies a filesystem path.

| Fixture | Static findings | Local replay |
| --- | --- | --- |
| already-correct | None | Two unchanged passes |
| stale-script | Missing dev script | Baseline failed, approved README change passed twice |
| missing-lock | Missing npm lock | Generation initially blocked, approved offline lock passed twice |
| undeclared-import | Undeclared import | Failed launch, manual review |
| bad-health | Missing dev script and health mismatch | Both repaired attempts returned 503 and failed |

R1–R10 retain their [measurable negative cases](m5-testing-automation.md#requirements-and-regressions). R3 changes received bytes before JSON parsing inside the test probe. R6 and R8 simulate changed inspection results. Hosted [M5 CI](https://github.com/HoneyTyagii/cleanclone/actions/runs/51081802040) passed 204 tests and reported trusted verification blocked. Later hosted results are recorded in the [Stage 4 report](system-test-report.md#original-suite-and-distribution).

## Distribution rehearsal

Two extractions into fresh directories, one containing a space, used separate empty npm caches. Each installed 34 packages, passed 188 ordinary tests and reproduced both artifacts byte for byte. CLI help, version and all five static reports worked in both. Each report matched the checkout JSON exactly and rendered as HTML. All 105 archived files matched the reviewed inputs. The inventory and content scan found no private evidence, credential patterns, dependency trees or user reports.

A loopback server served the demo under `/cleanclone/`. Chrome requested only that page. After disconnecting the browser, all five JSON downloads retained the recorded verdict reasons, source digests and attempt IDs. All five HTML exports reopened offline with their verdict reasons and bundled notices. CSP blocked an unapproved inline test script.

The documentation check covered 22 documents and 161 local links. All 29 distinct HTTPS link targets returned HTTP 200. Mermaid 13 rendered five diagrams in local Chrome. Hosted Markdown rendering can vary with the provider's Mermaid version.

## Reproduce the rehearsal

Use a fresh reviewed Linux checkout with Node 24, npm 11, Git, Bash, GNU tar, coreutils, gzip and Chrome. Reserve a new output directory. For a source archive, verify the two checksums from a trusted channel and extract into an empty parent. The fixture Git tree check requires a Git checkout.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run check
npm run coverage
npm run build
npm run test:browser
npm run test:smoke
npm audit --include=dev --audit-level=high
npm run release:prepare
(cd release && sha256sum -c SHA256SUMS)
cmp dist/index.html release/index.html
```

Set `release_dir` to the absolute path of the first output. From a second empty directory, install with a fresh cache and compare both checksums after rebuilding.

```sh
tar -xzf "$release_dir/cleanclone-source.tar.gz"
cd cleanclone
export npm_config_cache="$(mktemp -d)"
npm ci --ignore-scripts --no-audit --no-fund
node src/cli.js --help
npm run build
npm test
npm run release:prepare
cmp "$release_dir/SHA256SUMS" release/SHA256SUMS
```

With a fresh sibling output directory for each scan, reproduce the table above. Inspect exit 1 for confirmed blockers. Each successful render must produce a new owner-readable HTML file.

```sh
for project in examples/*; do
  output="../scan-${project##*/}"
  status=0
  node src/cli.js scan "$project" --out "$output" || status=$?
  case "$status" in 0|1) node src/cli.js report "$output/report.json" || break ;; *) break ;; esac
done
```

For local runtime regression only, follow the [dedicated worker setup](../README.md#m1-local-setup) and run `CLEANCLONE_TEST_IMAGE="$probe_image" npm run test:integration`. The tests verify reviewed fixture bytes before using local test plans. Avoid other Podman workloads on this worker.

## Packaging and licensing

- The [release script](../tools/release.sh) consumes an [explicit source inventory](../tools/release-files.txt), rejects links and normalizes archive ownership, modes and timestamps. Gzip omits filename and time. It builds a separate single-page demo and writes `SHA256SUMS` for both. Changes to the public inventory require explicit review. Checksums identify bytes. They do not authenticate the publisher.
- The private npm package has repository metadata, a Node engine constraint and an executable CLI. The npm dry run narrowed from 96 to 33 files. npm excludes the root lockfile used by verification. Distribute the reviewed source archive only after qualification. Keep npm publishing disabled. [npm package file rules](https://docs.npmjs.com/cli/v11/configuring-npm/package-json/)
- No project license has been selected. The rights holder must confirm ownership and permission for code, fixtures, screenshots, recordings and competition materials, choose terms, add the approved license to the distribution and align package metadata. Until then default copyright applies. [GitHub licensing guidance](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository)
- The esbuild input inventory identified Ajv, fast-deep-equal and @noble/hashes. Their [MIT notices](../THIRD_PARTY_NOTICES.md) travel inside the HTML, including offline exports. Recheck bundled inputs and notices on dependency changes. The source archive excludes installed dependencies, tool binaries and execution images.

## Static preview

Use `python3 -m http.server 4173 --bind 127.0.0.1 --directory dist` for a loopback preview or open the single file offline. **GitHub Pages** fits the existing repository and static subpath. After approval, use a dedicated site artifact containing only `index.html`. Preserve the inline script and stylesheet hashes. Exclude the source archive, user reports and all worker records. [GitHub Pages overview](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)

A local axe-core 4.14.1 pass reported zero WCAG 2.0/2.1 A and AA violations across 160 states (five scenarios, four tabs, both themes at 320, 390, 768 and 1440 pixels). No horizontal overflow or external requests were observed. Browser tests exercise keyboard focus, filtering, imports and downloads. This is Chromium evidence with automated accessibility coverage. Screen readers and other browser engines require separate assessment.

## Independent release qualification

1. **Freeze the revision.** A maintainer reviews the final source, dependencies, workflow permissions, fixture tree and archive manifest. Record the full approved commit SHA and reviewer decision outside the checkout. Require successful CI on that SHA. Discard builds and grants from earlier revisions.
2. **Review the environment.** Use a separately controlled preparation machine and an equivalent disposable Linux worker, isolated from PRs. Verify system binaries and libraries before using [the local image helper](../tools/probe-image.sh). Review the exact image ID, manifest, contents and runtime versions. Transfer that reviewed image unchanged. A fresh import can have a different ID. Require the [pinned seccomp bytes](../src/security.js), enforcing SELinux, rootless Podman, delegated cgroup v2 controllers, bounded mounts, no external network and the [closed launch profile](m3-verification.md). Confirm ownership recovery and a clean initial inventory.
3. **Prepare independently.** On the separately approved preparation host, inspect each original fixture and use the [plan and replay steps](../README.md#local-repair-verification). Obtain specific permission before any preparation replay. Review the baseline command, environment digest and complete operation plan. For missing-lock first confirm baseline-only denial, then independently review generation and its expected lock hash. Inspect the exact diff, workspace and original HTTP contract before approving a candidate. Preserve the rejection outcome for bad-health. Never obtain expected values from the qualification run.
4. **Issue external policy.** The independent approver supplies the [M5 policy fields](m5-testing-automation.md#trusted-verification) through a protected channel. Bind `revision`, `image`, `environment` and `expires` (Unix milliseconds) to the reviewed evaluation set. For each fixture record `source` and baseline `argvDigest` and `executionDigest`. Include `patch` and candidate digests for stale-script, missing-lock and bad-health. Only missing-lock adds `lock` and the `generate` digests. Allow time for all 15 evaluations and more than 390 seconds remaining before each invocation. Store the file outside Git, mode 0600, owned by root or the worker user. Verify provenance out of band. The gate trusts the policy file and provides no signature verification.
5. **Evaluate.** On the dedicated worker, check out the approved SHA from a trusted remote, verify a clean index and worktree, run locked installation and the regression suites. Confirm an empty managed resource inventory. Set `approved_sha`, `policy_path` and `private_dir` through the protected operator process. Use a fresh private directory outside the checkout. Run the following once with restricted output permissions.

```sh
set -eu
umask 077
test "$(git rev-parse HEAD)" = "$approved_sha"
test -z "$(git status --porcelain --untracked-files=all)"
npm run check
node tools/evaluations.mjs "$policy_path" > "$private_dir/evaluations.jsonl"
test "$(wc -l < "$private_dir/evaluations.jsonl")" -eq 15
```

6. **Accept or stop.** Require gate exit 0, three complete five-fixture rounds, matching conditions, 39 distinct final-report attempts and confirmed cleanup. Check managed containers, volumes, temporary directories and ownership journals. The reusable lock can remain. A policy mismatch, timeout, interrupted run, missing evidence or uncertain cleanup blocks qualification. Preserve partial evidence, reconcile only proven ownership and obtain fresh review for changed inputs. A reviewer must sign off on the actual records and artifact checksums.

## Release acceptance checklist

- [x] Local original and regression suites, fixture integrity, static smoke, dependency audit and cleanup.
- [x] Two cold installs, reproducible source archive and HTML, verified checksums and CLI reports.
- [x] Offline demo, responsive checks, report exports and recorded-evidence labels.
- [ ] Rights holder selects licensing terms and approves distribution contents.
- [ ] Maintainer chooses a release version and approves the final revision with hosted CI.
- [ ] Independent reviewer approves image, worker, expiring grants and completed three-round evaluation.
- [ ] Rebuild and authenticate checksums from that approved revision before any publication.
