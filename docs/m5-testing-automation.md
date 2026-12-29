# M5 testing and automation

## Execution boundaries

```mermaid
flowchart TD
  PR[PR or push to main] --> CI[Fresh Ubuntu hosted runner]
  CI --> Check[Locked install and static checks]
  Check --> Unit[CLI, schemas, mocked acquisition and coverage]
  Unit --> Build[Compare two builds]
  Build --> Browser[Offline Playwright and dependency audit]
  PR --> Inventory[Separate inventory without checkout]
  Inventory --> Blocked[Trusted execution blocked]
  Dispatch[Manual main dispatch] --> Smoke[Pinned public static scan]
  Review[External revision and operation grants] --> Worker[Dedicated trusted Linux worker]
  Worker --> Plan[Reconstruct approved operations and check preflight]
  Plan --> Gate[Three rounds on five fixture copies]
  Gate --> Evidence[Check outcomes, unique runs and cleanup]
```

[Ordinary checks](../.github/workflows/ci.yml) cancel superseded runs per ref. They use Node 24.22.3, script-disabled npm ci, no shared cache, no persisted checkout credentials and read-only contents. The two actions use immutable commit pins. The 15-minute job compares HTML bytes, runs offline browser tests with hosted Chrome and fails on high or critical npm advisories or audit errors. Review workflow, action source and lock changes before trusting a revision. PR tests execute checkout code on disposable infrastructure. They receive no project secrets, grants, deployment authority, trusted runner access or reusable artifacts. Analysed snapshots remain data.

All mandatory npm test scripts use [a second Node test reporter](../tools/mandatory.mjs). It requires a successful per-file summary with at least one executed test, matching totals and a final aggregate summary. A skip, TODO, cancellation, missing file summary or interrupted suite fails the command. This catches empty files and premature exits that Node can otherwise count as successful. The standard reporter retains individual diagnostics. The controlled cases live in [mandatory.test.js](../tests/mandatory.test.js).

A three-minute job with no repository permissions reports Podman, delegated controllers, seccomp and SELinux availability. A green inventory means only that inventory ran. The [hosted image inventory](https://github.com/actions/runner-images/blob/main/images/ubuntu/Ubuntu2404-Readme.md) cannot establish effective [rootless limits](https://docs.podman.io/en/latest/markdown/podman-run.1.html), the reviewed seccomp bytes, enforcing SELinux or approval. Never change those controls for CI. Follow [GitHub secure use guidance](https://docs.github.com/en/actions/reference/security/secure-use). A public self-hosted job would expose a privileged trust boundary to workflow changes.

The original manual smoke check is included in the [Stage 8 weekly and manual workflow](automation.md). It accepts no URL or ref inputs. The local live check matched the pinned Octocat SHA, snapshot digest and README-only inventory. Missing package metadata correctly gave incomplete coverage, exit 2 and no execution. Rate limits, network errors and changed evidence fail this check.

## Trusted verification

Run [local integration tests](../README.md#m1-local-setup) serially on a dedicated reviewed host. These tests explicitly exercise operation grants and faults on fixed inputs. They obtain local plans during testing and cannot authorize release. Hosted jobs never call them.

For the [independent approval procedure](implementation-plan.md#ci-approval-procedure), use a fresh ephemeral worker with a clean checkout of the approved SHA, locked install and independently reviewed image. A protected operator must verify checkout and policy provenance before running any code. Invoke `node tools/evaluations.mjs /absolute/path/to/grants.json` from the root. Keep stdout private. Never supply PR artifacts or grants learned from this invocation.

The external JSON file must be owned by root or the worker account and deny group and other writes. Use these fields from prior separately approved preparation.

- `revision` is the full Git SHA, `image` the 64-digit local image ID, `environment` the reviewed environment digest and `expires` Unix milliseconds. Require more than the 390-second invocation deadline remaining before each evaluation.
- `fixtures` maps each original directory name to its `source` digest and per-operation objects named `baseline`, `generate` and `candidate` as applicable. Each contains `argvDigest` and `executionDigest` from the full reviewed M3 plan. Include `patch` for candidates and `lock` for generation, using the reviewed patch digest and expected lock digest. Use sha256-prefixed digests.
- The gate recomputes operation bindings, passes each grant separately and checks observed evidence. Missing policy, bad grants, dirty checkout, verification errors or inconsistent records fail the gate. Preserve partial results and reconcile journals before retry. Keep only sanitized summaries for the review period. The policy file is a trusted input, without signature verification. External policy provisioning, protected dispatch and release approval remain outstanding.

### Evidence checks

Before execution the [trusted gate](../tools/evaluations.mjs) runs the same local preparation as the CLI. It constructs each workspace, diff, command, frozen contract and generation lock from the fixture, hashes the planned operation with the externally granted argv and environment digests and compares it to the corresponding grant. A separate empty-run CLI plan must match the approved baseline, image ID and environment. The gate checks expiry again before invoking the operation set.

For each completed evaluation the gate checks the raw v2 report before filtering any fields. It requires the exact planned patch bytes and digest, every plan and workspace digest, the preflight worker and manifest, expected fixture diagnosis, process exit, ordered variants, unique IDs, phase evidence, runtime versions, strict control types and confirmed cleanup. [Shared phase validation](../src/evidence.js) applies to both successful and expected-failure reports. In particular the bad-health fixture requires attributed 503 responses with false bodies through the readiness window on both candidates. Missing probes cannot satisfy that expected failure. The gate exports only selected summary fields and checks the 15 records for repeatability.

The [gate tests](../tests/evaluations.test.js) use synthetic test vectors. An additional local entry-point experiment supplied controlled child results to the evaluation process. Before correction, skipped probes with a string isolation flag and a substituted diff with a recomputed hash each yielded exit 0. After correction both yielded exit 2 at the first affected report. The internally consistent control exercised all 15 records. These results exercise the validator. Release authority still comes from a protected external policy.

## Requirements and regressions

| [Requirement](requirements.md) | Automated evidence |
| --- | --- |
| F1–F4 | `scan.test.js` checks immutable acquisition, snapshot races, archive containment, syntax and import handling, locks, semver, ports, aliases and redaction. Five static fixtures and three runtime comparisons exercise the original criteria. |
| F5 | `core.test.js`, `dashboard.test.js` and `dashboard.browser.js` check CLI exits, schemas, report consistency, search, keyboard use, both themes, narrow layouts, offline CSP, imports, downloads, path redaction and contradictory evidence. |
| F6 | `verify.test.js` and `verify.integration.js` check minimal applicable LF and CRLF changes, exact instructions and unchanged sources. |
| F7–F8 | `podman.integration.js` covers effective controls, listener attribution, authorization drift, output limits, interruption and ownership recovery. Verification tests compare independent attempts, HTTP contracts and cleanup. `regression.test.js` rejects stale and cross-operation grants and inconsistent evaluation sets. |

Each [original regression](review-resolution.md#regression-requirements) requires zero verified verdicts. See `tests/regression.test.js` for R1 and R5 and `tests/verify.integration.js` for the rest. Compare CLI status, JSON and HTML summary.

| Case | Observable gate |
| --- | --- |
| R1 | Failing prestart blocks with lifecycle_unsupported, exit 2, no attempts. |
| R2 | One attributed 200 then observed process termination gives service_exited, failed 1. |
| R3 | Attributed 200 responses with false JSON through the 15-second window give body_mismatch, failed 1. |
| R4 | Missing script, one ready candidate and a second too late for stability give mixed_attempts, inconclusive 2. |
| R5 | Declared and locked semver blocks with dependency_ineligible in empty and populated cache cases, exit 2, no install or undeclared finding. |
| R6 | Changed image observation after one pass yields environment_drift, inconclusive 2, both digests retained, no repeat. |
| R7 | Baseline grant alone gives generation_unapproved, blocked 2, one install failure and no lock write. |
| R8 | Missing memory delegation gives unsafe_profile, blocked 2, no attempt. |
| R9 | Two cleanup_failed results, blocked 2, one launch total, retained journal until reconciliation. |
| R10 | Persistent 503 after launch correction fails twice against the original 200 contract, status_mismatch, exit 1. |

### Probe experiments

R2–R4 retain post-run fault injection and add a second layer inside the isolated probe. Planning and replay both include the instrumented helper bytes in their digests. The application, README and original HTTP expectation stay intact.

- R2 terminates the real service after the first attributed sample. The helper checks npm termination, workspace integrity and an empty process tree before classifying the exit.
- R3 corrupts the received JSON chunk after real socket ownership checks and before parsing. The probe parses the false body and repeats through the real deadline. The closed template always produces true for HTTP 200, so the fault is on the receiving side.
- R4 signals only the second candidate's test helper to pause after its first response. Both candidates share the same execution digest. The timer expires before stability and the first pass plus timeout produce an inconclusive result.

Before correction the helper classified R2 and R4 as listener_unattributed. R3 already detected the corrupted response. Ambiguous ownership still blocks execution. R6 and R8 simulate changed inspection results. R9 faults removal and checks retention and reconciliation of the ownership journal.

## Local measurements

Measured on 22 December 2026 with Node 24.22.3, npm 11.19.1, Chrome and rootless Podman 6.2.1. These measurements cover the local worker.

| Local check | Result |
| --- | --- |
| Unit, CLI, schemas, static regression and mocks | 185 passed, including a clean-install rerun |
| Podman | 69 passed in one serial suite (384.97 seconds) |
| Offline Playwright | 19 passed |
| Total | 273 passed including all 252 earlier tests, zero failures, skips or cancellations |
| Install and build | Two separate script-disabled installs and the working copy produced identical HTML, SHA-256 `cb7d6ca19e231a2ba2574ce0756150c52b27fe9f145d64fa10357eae56979f76` |
| Other gates | actionlint 1.7.12 passed both workflows. npm audit reported zero vulnerabilities. An intentionally wrong temporary assertion expected static exit 1 for the control, observed 0 and failed the test process with exit 1. |

Node's experimental coverage for loaded `src/**/*.js` in the ordinary suite measured **79.50% lines, 86.37% branches and 86.46% functions**. This excludes unloaded files, browser execution, container probes and the separate integration suite. Low line coverage in runner.js (19.72%), security.js (27.78%) and verify.js (42.19%) makes this a poor proxy for runtime safety. No coverage threshold was assumed.

Across three rounds in random directories, all 15 local evaluation records matched under one environment digest. Their final reports contained 39 distinct attempt IDs with confirmed cleanup. The count excludes preparatory invocations. Original fixture hashes matched all 19 files. No tested credential canaries appeared in the captured results.

| Fixture | Consistent results | Final report sequence |
| --- | --- | --- |
| already-correct | 3/3 unchanged verified | ready twice |
| stale-script | 3/3 repair verified | missing script, ready twice |
| missing-lock | 3/3 blocked without generation, then verified with separate grants | lock missing, generated, ready twice |
| undeclared-import | 3/3 manual review required | undeclared dependency, no probe |
| bad-health | 3/3 failed | missing script, HTTP 503 twice |

Local checks exercised cgroup v2 CPU, memory and PID restrictions, bounded storage, controlled network denial, output limits and recovery with SELinux enforcing and seccomp enabled. The independent timer stopped after 90.138 seconds. Final inspection found zero managed containers, volumes, evaluation directories or recovery journals. The reusable lock remains.

Both workflow files passed local syntax validation. Consult the Actions run for the published revision to check hosted job outcomes. Missing external grants returned exit 2 locally. The positive independent worker path still needs a protected approved revision and grants. These local results cannot qualify a release on their own.
