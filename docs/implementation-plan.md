# Implementation plan

Target a release candidate by 5 January and a release decision by **7 January 2027**, ahead of the 8 January deadline. Dates use India Standard Time. Assume one primary contributor and access to a Linux host with delegated cgroup v2. All gates are prospective. Stage 2 produces design documents only.

## Milestones and acceptance gates

| Dates | Scope and dependency | Acceptance criteria |
| --- | --- | --- |
| 16–18 Dec | M1. Establish Node.js 24/npm CLI contracts, JSON schema and rootless Podman feasibility first. | A controlled service answers an internal loopback probe with networking disabled. CPU, memory, PID and timeout enforcement are demonstrated. Missing delegation blocks execution. Record tested versions and image digest. |
| 19–22 Dec | M2. Build local and public GitHub snapshot intake and static analysis against M1 contracts. | Resolve an immutable SHA, handle rate limits and reject unsafe archives. Find all five expected discrepancies with zero extra blockers and zero edits to the control. All three Node target comparisons pass. No target processes start. |
| 23–27 Dec | M3. Integrate trust checks, offline baseline, candidate review and clean replay using M1 and M2. | Match all five [expected outcomes](validation-workflow.md). Missing-lock is blocked by default. Assert zero generation without explicit approval. Both approved repairs pass twice. A 503 fails readiness. Missing trust, changed digest and unsupported dependencies block safely. Confirm source integrity and cleanup after every attempt. |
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

Run Podman checks only on reviewed protected-branch revisions or manually approved dispatches bound to an approved SHA. Use an ephemeral Linux worker and a reviewed fixture digest allowlist. Never pass arbitrary repository URLs or PR artifacts to execution jobs. Publish only sanitized summaries with short retention. Require successful trusted verification for release. Schedule repeat checks on the protected branch after release.

## Schedule risks

If hosted controllers are unavailable, use a dedicated disposable Linux worker and retain the same preflight. Reserve the buffer for isolation and repeatability failures. Defer broad framework detection, private repositories, online resolution, additional package managers and hosted reports. If isolation or reproducibility remains unresolved, label any static preview explicitly and keep the full MVP release blocked.
