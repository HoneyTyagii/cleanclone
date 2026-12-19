# Implementation plan

> The [M1 amendment](m1-amendment.md) covers the synthetic control. The [M3 amendment](m3-verification.md) allows normal npm lifecycle execution for a second closed local template with operation-specific approvals. General project execution remains blocked.

Target a release candidate by 5 January and a release decision by **7 January 2027**, ahead of the 8 January deadline. Dates use India Standard Time. Assume one primary contributor and access to a Linux host with delegated cgroup v2. All gates are prospective. Stage 2 produces design documents only.

## Milestones and acceptance gates

| Dates | Scope and dependency | Acceptance criteria |
| --- | --- | --- |
| 16–18 Dec | M1. Establish Node.js 24/npm CLI contracts, JSON schema and rootless Podman feasibility first. | A controlled service answers an internal loopback probe with networking disabled. CPU, memory, PID and timeout enforcement are demonstrated. Missing delegation blocks execution. Record tested versions and image digest. Pass every M1 check below. |
| 19–22 Dec | M2. Build local and public GitHub snapshot intake and static analysis against M1 contracts. | Resolve an immutable SHA, handle rate limits and reject unsafe archives. Find all five expected discrepancies with zero extra blockers and zero edits to the control. All three Node target comparisons pass. No target processes start. |
| 23–27 Dec | M3. Integrate trust checks, offline baseline, candidate review and clean replay using M1 and M2. | Match all five [expected outcomes](validation-workflow.md). Missing-lock is blocked by default. Assert zero generation without explicit approval. Both approved repairs pass twice. Persistent 503 fails readiness. Missing trust, changed input and unsupported dependencies block safely. Safe worker drift after a matching run is inconclusive. Confirm source integrity and cleanup after every attempt. |
| 28–30 Dec | M4. Complete terminal, JSON and offline HTML reporting from shared evidence. | Schema validation, exit codes and displayed verdicts agree for all modes. Filters, keyboard navigation and run comparison work offline. Hostile text renders inertly. |
| 31 Dec–3 Jan | M5. Integrate GitHub Actions and run unit, integration, abuse and regression suites. | Preserve 15 evaluation records with consistent classifications, no leaked canaries and no leftover containers. Demonstrate a failing gate on a deliberately wrong expected result in a temporary test. |
| 4–5 Jan | M6. Review, document and rehearse release from a clean checkout. | Reproduce installation and all five examples using published instructions. Review supported platforms, security assumptions, report samples and troubleshooting. Resolve release-blocking defects. |
| 6–7 Jan | Buffer for fixes, full rerun and release decision. | Record revision, environment, evidence, remaining limitations and decision. Require every mandatory gate before declaring the MVP verified. |

## Test strategy

- **Unit** — Use `node:test` for Markdown extraction, semver intersections, scoped imports, aliases, built-ins, missing locks, script selection, diff limits, status reduction, timeouts and redaction. Include alternative valid commands, comments, dead code and ambiguous health paths as negative cases.
- **Integration** — Exercise the CLI against recorded GitHub responses, redirects, truncation and malformed inputs. Run a separately triggered live public static smoke test. Test actual rootless isolation on a trusted Linux worker, including cancellation, offline failure and recovery. Validate HTML with keyboard and browser automation.
- **Regression** — Copy fixtures into randomly named directories and compare hashes before and after. Match findings by rule and evidence, independent of folder names. Run three complete evaluations per fixture. Include synthetic 200/wrong-body, delayed startup, mixed pass/fail, missing cgroups and interrupted cleanup cases. Keep infrastructure failures visible.
- **Review** — Trace F1–F4 to M2, F5 to M4, F6–F8 to M3–M5. Check all [Stage 1 thresholds](success-criteria.md). Record raw counts, skipped checks and reason codes. Performance and onboarding savings require later independent measurement.

## GitHub Actions policy

Run lint, unit, static fixture regression, mocked integration and report checks on pull requests and pushes using fresh hosted workers. Use Node 24, locked npm installs, read-only contents permissions, disabled credential persistence, actions pinned to full commit SHAs and job timeouts. Fork jobs receive no secrets or access to trusted workers.

Run Podman checks only on reviewed protected-branch revisions or manually approved dispatches bound to an approved SHA. Use an ephemeral Linux worker with operation-specific fixture approvals. Never pass arbitrary repository URLs or PR artifacts to execution jobs. Publish only sanitized summaries with short retention. Require successful trusted verification for release. Schedule repeat checks on the protected branch after release.

## Schedule risks

If hosted controllers are unavailable, use a dedicated disposable Linux worker and retain the same preflight. Reserve the buffer for isolation and repeatability failures. Defer broad framework detection, private repositories, online resolution, additional package managers and hosted reports. If isolation or reproducibility remains unresolved, label any static preview explicitly and keep the full MVP release blocked.

## M1 isolation acceptance

Require a disposable synthetic service on the intended Linux worker. Capture observed values and exit reasons in sanitized evidence. All gates must pass before project execution is enabled.

1. Confirm local rootless engine, nonzero UID, user namespace mapping, dropped capabilities, no-new-privileges, active seccomp and the approved image digest. Inspect actual container settings and the effective cgroup v2 hierarchy.
2. Verify CPU quota/period equals 1, memory maximum 536870912 bytes, swap maximum 0 and PID maximum 128. Exercise bounded synthetic workloads to observe throttling and memory/PID enforcement. Record any stricter ancestor limit and reject deviations from the approved profile.
3. Inspect mount flags and capacities. Confirm writable workspace and temp caps of 192 and 32 MiB respectively, failed writes beyond each cap and zero unexpected writable storage or persistent volumes. Check root, shared memory and runtime paths. Verify zero host sentinel changes and zero credential canaries in output.
4. Observe three successful loopback samples over at least one second with [listener attribution](validation-workflow.md#listener-attribution) under the approved UID and capability limits. Require a competing listener to block verification. If ownership cannot be observed, keep execution disabled. Require denied connections to a controlled external listener, zero published ports and no host socket access.
5. Exercise normal exit, failure, cancellation, output overflow, timeout and abrupt supervisor loss. Require termination on exceeding 256 KiB per stream. Kill the supervisor after workload start and verify engine termination by 90 seconds plus five seconds observation tolerance. Require zero owned containers, volumes or temporary files after cleanup or startup reconciliation. Preserve unrelated resources. Inject supervisor loss after intent sync, after create before ID sync, and after ID sync before start. On restart require zero orphaned resources and zero project starts during recovery. A concurrent invocation must return runner_busy with zero changes to the active run.
6. Simulate unavailable controllers, unexpected mounts, disabled deadline, failed cleanup and initial stale approval independently. Require blocked status, exit 2 and zero further target launches for each. Keep static scanning available. Never fall back to host execution.

7. Prove [lifecycle coverage](security-model.md#lifecycle-equivalence) with the [S1 cases](review-resolution.md#s1-runtime-acceptance) under the same rootless restrictions. Require two clean passes for the non-delegating control. For each prohibited or uncertain case require blocked, exit 2, zero verified verdicts and confirmed cleanup. Check the recorded reason and launch count. If brief delegation or loss of evidence can escape detection, keep project execution disabled.

## CI approval procedure

Use a protected, maintainer-reviewed fixture policy external to PR-controlled inputs. Prepare grants from the versioned expected worker profile before assigning an ephemeral worker. Bind each grant to the approved revision, fixture digest, operation and planned execution digest. Apply the [drift decisions](architecture.md#drift-decisions) before each transfer. Require equivalent workers with different ephemeral IDs to match. Test an initially mismatched safe profile and unsafe drift separately from R6. The baseline grant cannot permit generation. A separate generation grant must name the expected lock hash. Require an independently approved candidate diff and execution digest for replay. Obtain expected hashes through prior explicitly approved disposable preparation and review. Reject missing, expired or mismatched grants before that operation. Never learn expected hashes from the run under test.

Test denial with baseline-only permission and test the approved path separately. The three repeatability evaluations use reviewed grants valid for that evaluation set. Execute all [review regression cases](review-resolution.md#regression-requirements) before release.
