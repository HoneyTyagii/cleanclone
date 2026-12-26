# Stage 4 system test report

**23 December 2026 · independent engineering test pass.** Tested the merged M6 revision `f15d251be8b3feafe3fe59059f12fd6aa0d45f5f`. This report records observations on that revision and reproducible defects. The discovery pass left production code and the 19 original sample files untouched. The subsequent corrections and permanent tests are on the Stage 4 branch.

**Original verdict — request changes.** The M6 baseline passed its original suites, distribution rehearsal and fixture workflows. Ten new assertions exposed three P1 static-analysis defects and one P2 report parity defect. The tables below describe that baseline unless marked as a retest. See the [correction results](#stage-4-corrections-and-retest) for the current assessment.

## Environment and methodology

Linux x86-64 (kernel 7.3.9-300.fc45.x86_64), Node 24.22.3, npm 11.19.1, Podman 6.2.1 with local rootless execution, SELinux enforcing, seccomp enabled and cgroup v2 CPU, memory and PID controllers. Chromium testing used Chrome 157 with Playwright. The existing reviewed local test image was used without relaxing the worker policy.

- Tested a fresh local clone at the exact revision and a separate extracted distribution in a directory containing spaces. Both used separate new npm cache directories and script-disabled locked installs.
- Exercised CLI scans and reports directly. Compared snapshot digests, exit codes and report bytes across environments. All remote repository inputs used pinned public SHAs and static acquisition only.
- Replayed the existing five fixture workflows on separately copied inputs. The integration suite verifies the source fingerprints and obtains operation-specific local test plans for the closed profile. Those test plans carry no independent release authority.
- Independently generated additional local projects from the documented closed service template and tested the actual process, response and source integrity. No arbitrary external repository code or README commands were executed.
- Exercised malformed, oversized and unsupported inputs. Inspected genuine recorded and imported reports in Chromium, both offline and through a temporary loopback subpath. The accessibility audit used axe-core 4.14.1.
- Preserved raw private experiment results, including failures, outside the public repository. Public measurements below contain only non-sensitive summaries.

## Requirements traceability

| [Requirement](requirements.md) | System evidence | Result |
| --- | --- | --- |
| F1 | Pinned GitHub scans, duplicate acquisitions, fixture tree and snapshot hash comparisons, bounded local input tests | Passed |
| F2 | Static README command parsing, malformed and unsupported inputs, no target processes | Passed for original cases |
| F3 | Five expected blocker detections, lock, entry point and dependency tests | Defects S4-1 and S4-2 |
| F4 | Node 24, 22 and unknown target tests, documented environment names and controlled README examples | Defect S4-3 |
| F5 | Human-readable CLI, JSON schema, offline imports and exports, sensitive-pattern tests | Defect S4-4 |
| F6 | Reviewed one-line LF/CRLF repairs and distinct lock generation grants, source byte preservation | Passed on eligible test inputs |
| F7 | Rootless worker controls, approval replay and mismatch, process and HTTP attribution, fault-injection and recovery tests | Passed locally within closed profile |
| F8 | Three independent original fixture workflow rounds, repeated candidate verdicts, recorded demo, no cleanup residue | Passed locally within closed profile |

The original [success criteria](success-criteria.md) and [R1–R10 regression map](m5-testing-automation.md#requirements-and-regressions) drove the test selection. The original R1–R10 automated cases all passed. The R3 wrong-body test corrupts received response bytes in the instrumented probe. R6 and R8 deliberately simulate changed inspection results. R9 injects persistent cleanup denial and verifies recovery after the fault clears. These distinctions remain part of the evidence.

## Original suite and distribution

| Execution | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Fresh checkout ordinary tests with coverage | 188 | 0 | 0 |
| Fresh checkout Chrome browser tests | 19 | 0 | 0 |
| Rootless Podman full serial integration | 69 | 0 | 0 |
| Total distinct existing tests | 276 | 0 | 0 |
| Separate archive ordinary and browser repeat | 207 | 0 | 0 |

Loaded ordinary-suite source coverage measured 79.61% lines, 86.36% branches and 86.46% functions on both installs. Unloaded code, container execution and browser JavaScript are outside that coverage figure. Dependency audit reported zero vulnerabilities at the time of the check.

The fresh clone and archive installed 34 packages each with `npm ci --ignore-scripts --no-audit --no-fund`. Both built and repackaged the baseline artifacts byte for byte. The initial Stage 4 documentation check covered 23 documents and 173 local links. CLI help, version, five static JSON reports and five HTML renders worked from each location. Original reports and the three repeated local scan rounds matched exactly. The baseline distribution has 105 files. The baseline release inventory predates the new Stage 4 report and tests.

| Artifact | Size | SHA-256 |
| --- | ---: | --- |
| Standalone HTML | 235,049 bytes | `6602d6e9a1b10506d85ad24240d97ccb30aff841b1559b557610887d03e5fed3` |
| Source archive | 717,841 bytes | `8ee552762fc742d21027b4e2ccd7090358cfcfe4fac56cfc7d7c582b330c1815` |

Two previous hosted runs were independently checked against their head SHAs and logs. The [main push](https://github.com/HoneyTyagii/cleanclone/actions/runs/51348899002) corresponds exactly to the tested revision. The [last M6 PR run](https://github.com/HoneyTyagii/cleanclone/actions/runs/51348583901) corresponds to its approved source tree. Each passed 188 ordinary and 19 browser tests, fixture and link checks, duplicate builds and dependency audit. GitGuardian passed on the PR. Hosted capability inventory completed with trusted execution explicitly blocked. Hosted workers ran zero isolation tests. These runs predate the Stage 4 tests.

## Original fixture evaluations

All five static scans matched the original oracle in both installations and all three timed repeats. There were five expected confirmed blockers, zero extra blockers and no target runs. Node 24 matched the declared version, Node 22 produced a conflict and unknown yielded incomplete coverage.

| Fixture | Expected static findings | Expected replay outcome | Observed across three rounds |
| --- | --- | --- | --- |
| already-correct | None | Unchanged verified | Ready, ready |
| stale-script | Missing dev script | Repair verified | Missing script, ready, ready |
| missing-lock | Missing lock | Blocked until generation and patch approvals, then verified | Missing lock, generated, ready, ready |
| undeclared-import | Undeclared dependency | Failed, manual review | Undeclared dependency, probe skipped |
| bad-health | Missing script and health mismatch | Failed after launch correction | Missing script, status mismatch twice |

Use the `closed local workflow` cases in [verify.integration.js](../tests/verify.integration.js) to repeat the five cases after the full integration suite. Local replay evaluates the approved exact bytes and records a unique ID for each attempt, including failed phases. The five workflows also check that source digests remain unchanged and the dashboard's portable report agrees.

The three rounds passed **15/15 complete fixture workflow evaluations**. The final reports contain 39 unique attempt IDs under one matching environment digest, with confirmed cleanup in all 39. Source and repair digests and per-phase execution digests matched across rounds. These final-report counts exclude the separate plan and preliminary approval invocations. The two additional rounds passed five tests each, with zero failures or skips.

## Additional closed-profile projects

The new [stage4-profile integration tests](../tests/stage4-profile.integration.js) construct packages with novel random names, version 2.7.4, independently written manifest/lock and the reviewed literal loopback server template. Their plan commands and contract are checked against explicit expected arguments before local test approval. The tests use temporary directories and compare independent file hashes before and after verification. The stale approval check changes only the disposable README title, requires zero runs and restores the original.

All four cases passed with zero failures or skips. Each stale trust attempt was blocked with zero runs. The generated lock never appeared in the original directory. The 418 case required both candidate responses to be attributed and retain the unchanged expected 200/true contract. The new suite took 62.65 seconds and had a host-process peak RSS of 98,136 KiB.

| Independent synthetic case | Expected and observed | Workflow time |
| --- | --- | ---: |
| healthy non-fixture package | unchanged_verified (exit 0), ready → ready | 5.48 s |
| CRLF correction for custom command | repair_verified (exit 0), script_missing → ready → ready | 8.33 s |
| 418 persists after custom command correction | status_mismatch (exit 1), script_missing → status_mismatch → status_mismatch | 36.16 s |
| new dependency-free package with absent lock | repair_verified (exit 0), lock_missing → generated → ready → ready | 12.49 s |

Final inventory after all test rounds and synthetic cases found zero managed containers, zero volumes, no retained ownership journals and no temporary evaluation directories. SELinux remained enforcing. The reusable lock remained. Across the baseline and new profile suite there were **280 distinct passing tests**. The ten additional assertions below failed on the baseline.

## Public static analysis corpus

The corpus deliberately includes tiny direct Node entries, libraries, framework samples, a Python project, an oversized repository and CleanClone itself. Each SHA was resolved and supplied explicitly to the CLI. Each was scanned twice. The 12 paired JSON reports were byte-identical, with matching immutable SHA provenance and empty runtime evidence. There were ten acquired snapshots, three complete scans, seven acquired scans requiring review and two rejected acquisitions. This is a selected coverage sample. The completed scans do not establish general runtime health or population accuracy.

| Repository | Commit SHA | Observed result (both scans) |
| --- | --- | --- |
| octocat/Hello-World | `7fd1a60b01f91b314f59955a4e4d4e80d8edf11d` | 2 · no npm manifest or setup pair |
| BigSkyCoder2003/challenge10_1CS493 | `bb977b7fdbdcd7665380ad9e1ac77145555a370a` | 0 · complete, no findings |
| DialloAbdourahman/hello-world | `bf0f58caac51018e4af82d6b2e28ee3f2803d924` | 0 · complete, no findings |
| AhmedmmAli/node-hello-world | `a3d50d9f0bafbdce6cad1b5bb51ca25c4ccab2fc` | 0 · complete with missing-lock warning for npm install |
| expressjs/express | `43fca52d28a422c8be48fd489cbd4f2d6152bab6` | 2 · directory and alternate setup steps, excluded npm config |
| sindresorhus/slugify | `99b35c2b0d6ccfad2b96ba9ce6997c6365b9a4b7` | 2 · library, unclear launch and excluded npm config |
| render-examples/express-hello-world | `039c34770852fb07cef7f9f0f8534c5de408b207` | 2 · unsupported structure and setup ambiguity |
| Azure-Samples/nodejs-docs-hello-world | `ab8695145fc34326f6b31b5d55eef4f7e22e7f18` | 2 · missing recognized setup pair |
| pallets/flask | `49943b5a94413a530761350f04e896f76e8d620e` | 2 · no npm manifest |
| github/gitignore | `2dd7806f98e9d52e8568c52afe126c0721f38dcf` | 2 · unsafe_snapshot, no snapshot digest |
| npm/cli | `7acc37758c66bd6c7fb04d80e21b61c2e886a71a` | 2 · snapshot_limit, no snapshot digest |
| HoneyTyagii/cleanclone | `f15d251be8b3feafe3fe59059f12fd6aa0d45f5f` | 2 · nested packages and ambiguous setup, plus two false confirmed version findings (S4-3) |

Example reproduction (public data only, exit 2 is expected).

```sh
node src/cli.js scan https://github.com/octocat/Hello-World \
  --ref 7fd1a60b01f91b314f59955a4e4d4e80d8edf11d --json
```

## Boundary and dashboard results

Sixteen further local CLI cases passed, covering malformed manifests, invalid UTF-8, symlinks, hardlinks, a FIFO, files above 5 MiB, above 5,000 entries, aggregate content above 100 MiB, nested packages, in-tree output refusal, existing-output refusal, three Node target classifications, non-GitHub URL rejection and environment-value privacy. The secret canaries were generated locally, appeared in neither stdout nor stderr, and the report preserved only the documented variable name. All static runs had an empty runtime attempt list. The earlier full integration tests also exercise bounded output for both npm phases, controlled external network denial, cgroup exhaustion, the independent 90-second timer, SIGKILL/SIGTERM and persistent recovery failure. The engine timer expired after 90.067 seconds.

On a temporary loopback subpath, Chrome requested the standalone HTML once. After setting offline mode, all five genuine demos retained their verdicts, source digests, exact patch bytes and run IDs through JSON exports. All five standalone HTML downloads reopened offline. Imported a genuine CLI report, rejected malformed JSON, and independently confirmed S4-4 in a browser export. An unauthorized inline script did not execute under CSP. All 160 combinations of four viewport widths (320, 390, 768, 1440), two themes, five scenarios and four sections had no page overflow or reported axe WCAG 2.0/2.1 A/AA violations. The 19 browser tests cover keyboard navigation, filters, import failures and security regressions. Accessibility observations do not establish manual screen-reader or cross-browser conformance.

## Confirmed defects and regressions

Before editing production code, running `node --test tests/stage4-known-gaps.mjs` reproduced all ten failures with zero skips. The file now runs as [stage4.test.js](../tests/stage4.test.js) in the mandatory ordinary suite. All ten test bodies are unchanged. To reproduce the baseline, copy this test file into a separate checkout at the M6 revision above, install the locked dependencies with scripts disabled and run the command below.

```sh
node --test tests/stage4.test.js
```

| ID and severity | Expected and observed | Impact and reproduction |
| --- | --- | --- |
| S4-1 · P1 | Explicit CommonJS entry with an ES import and explicit ES module with an unbound bare require should be diagnosed or incomplete. All four forms returned complete, exit 0, zero findings. | [javascript.js](../src/scan/javascript.js) previously parsed all sources as modules and assumed an unbound require is available. Two CommonJS examples independently failed Node 24's non-executing syntax check. Node 24's module eval reports `typeof require` as undefined. Fix module-kind inference from extension and nearest package type before processing references. |
| S4-2 · P1 | Missing JSON import attribute and malformed literal CommonJS JSON target should be diagnosed or incomplete. Both returned complete. A valid CommonJS directory `settings/index.json` was incorrectly reported missing, exit 1. | [javascript.js](../src/scan/javascript.js) skipped parsing JSON targets and omitted index.json from local CommonJS candidates. Node 24 demonstrated ERR_IMPORT_ATTRIBUTE_MISSING using a synthetic JSON data URL and accepted the valid attribute. JSON.parse rejects the malformed bytes. createRequire.resolve locates the directory index without executing it. Respect JSON loading rules and conservative classification. |
| S4-3 · P1 | Version examples and lockfile-format text should not become mandatory runtime constraints. Both returned false confirmed conflicts. | [analyze.js](../src/scan/analyze.js) scanned README text for Node/npm versions without respecting command or prose context. At the pinned CleanClone revision, README line 66 shows a CLI scan using `--target-node 22` and line 72 describes npm v2/v3 lockfiles. It reported confirmed node_conflict and npm_conflict. Distinguish declared prerequisites from examples and lockfile versions. |
| S4-4 · P2 | A valid complete scan's documented response object `{"ready":true,"db":false}` should survive report projection. The exported expected object was empty. | [data.js](../src/dashboard/data.js) filtered contract.expected to only ok even though the [scan schema](../src/scan/schema.json) permits Boolean fields. Both CLI shared projection and offline browser JSON export reproduced the loss. Retain supported, safely validated Boolean keys for scan reports without changing the closed verification contract. |

S4-1 and S4-2 produced six false-negative static completions and one false-positive missing-module blocker in controlled cases. S4-3 produced two false confirmed runtime blockers in controlled cases and the same two in the real project scan. S4-4 is evidence loss, with no erroneous Verified verdict observed. The positive CommonJS, ESM and correctly attributed JSON-import controls completed without findings. These are targeted test counts, not accuracy rates. Reference the Node module rules for [ES modules and JSON attributes](https://nodejs.org/docs/latest-v24.x/api/esm.html), [package module formats](https://nodejs.org/docs/latest-v24.x/api/packages.html) and [CommonJS directory resolution](https://nodejs.org/docs/latest-v24.x/api/modules.html). The reproducers also check the actual Node 24 runtime.

## Performance measurements

Elapsed wall time and maximum resident set size for CLI processes were measured with GNU time on this host. The measurements include startup, acquisition, parsing and report writes. Network latency and concurrent local test activity affect the timings. Maximum RSS is process high-water memory, not aggregate memory across all child/container processes.

| Measurement | Result |
| --- | --- |
| 15 local fixture scans | 0.20–0.37 s, median 0.23 s; 104,984–106,912 KiB peak RSS |
| 24 pinned public scans (two rounds) | 1.40–3.52 s; 135,192–144,800 KiB peak RSS |
| Fresh checkout npm install | 2.63 s, 157,852 KiB max RSS |
| Archive npm install | 1.18 s, 170,560 KiB max RSS |
| 16 local boundary probes including sparse aggregate input | 3.47 s total, 202,392 KiB max RSS |
| Standalone HTML | 235,049 bytes raw; 44,922 bytes gzip |
| Full 69-test integration suite | 377.85 s wall time, host process max RSS 111,288 KiB |

| Fixture workflow (including planning and intermediate approvals) | Round 1 | Round 2 | Round 3 | Median |
| --- | ---: | ---: | ---: | ---: |
| already-correct | 5.04 s | 5.26 s | 5.08 s | 5.08 s |
| stale-script | 8.19 s | 8.67 s | 7.71 s | 8.19 s |
| missing-lock | 10.90 s | 11.56 s | 12.23 s | 11.56 s |
| undeclared-import | 1.64 s | 1.67 s | 1.70 s | 1.67 s |
| bad-health | 36.48 s | 37.27 s | 37.24 s | 37.24 s |

The effective container limits exercised by the M1 controls remain one CPU, 512 MiB memory, zero swap, 128 PIDs, private 192 MiB and 32 MiB tmpfs mounts, independent 90-second lifetime and 256 KiB per output stream. Container aggregate peak consumption was not independently measured in this pass. No performance or onboarding-time savings claim is made.

## Stage 4 corrections and retest

The ten original regressions went from **0/10 to 10/10 passing**. The following results apply to the corrected working tree. A static warning with uncertain confidence makes coverage incomplete and returns exit 2. A completed static scan cannot award a verification verdict.

| Defect | Baseline | Corrected result and controls |
| --- | --- | --- |
| S4-1 · P1 · F3 | Four invalid entries completed silently | All four moved from exit 0 to exit 2. CommonJS syntax errors report source_unparsed and unavailable require bindings report unsupported_import. The scanner parses CommonJS and ESM separately by extension and package type. It checks untyped JavaScript for module syntax and reports uncertainty for unsupported targets. Tests distinguish dynamic import from static import, check wrapper bindings and detect top-level await through a synchronously required ESM graph. |
| S4-2 · P1 · F3 | Two invalid JSON loads completed and one valid directory failed | Missing attributes and malformed JSON moved from exit 0 to exit 2 with unsupported_import and invalid_json respectively. CommonJS finds the directory index, exit 0. File precedence, explicit ESM paths, named exports, URL suffixes, dynamic options and createRequire have separate controls. A nested package main stays outside scope. |
| S4-3 · P1 · F4 | Two false version conflicts in synthetic inputs and two at pinned CleanClone | Zero such conflicts. Markdown code blocks and CLI option names are excluded from prerequisite extraction. Lock format numbers are distinguished from npm constraints. A control declaring Node 22 and npm 10 still produces both conflicts against the default targets. |
| S4-4 · P2 · F5 | Portable expected body became an empty object | Both Boolean values survive projection, including false. A second CLI scan with three fields passes browser import, visible rendering at 320 px, JSON export, reopened HTML export and CLI-generated HTML. Invalid values, unsafe names and credential patterns are rejected. The closed verification contract is unchanged. |

These controls follow Node’s [package format and syntax detection rules](https://nodejs.org/docs/latest-v24.x/api/packages.html#syntax-detection), [JSON module rules](https://nodejs.org/docs/latest-v24.x/api/esm.html#json-modules), [CommonJS resolution algorithm](https://nodejs.org/docs/latest-v24.x/api/modules.html#all-together) and the [npm lockfile version definition](https://docs.npmjs.com/cli/v11/configuring-npm/package-lock-json/#lockfileversion). Additional tests caught an intermediate false warning for a default JSON binding, an unhandled “npm v2 and v3 lockfiles” phrase and missing review for older syntax-detection targets. All passed after correction.

![Static scan showing the expected HTTP 200 response with ready true and db false](screenshots/stage4-expected-json.png)

### Repeating the checks

Use Node 24.22.3, npm 11 and Chrome. Run the ordinary checks on a clean installation. Run integration only on a reviewed local worker meeting the [isolation requirements](m1-feasibility.md) with a reviewed local test image. Do not use release credentials for tests.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run check
npm run coverage
npm run build
npm run test:browser
npm audit --audit-level=high --include=dev
```

The integration suite includes the first five fixture evaluations. With `CLEANCLONE_TEST_IMAGE` set to the reviewed image ID, run the suite serially and repeat just those five workflows twice.

```sh
npm run test:integration
for round in 2 3; do
  node --test --test-name-pattern='closed local workflow' tests/verify.integration.js || exit 1
done
```

### Corrected measurements

The Stage 4 [PR #8 run](https://github.com/HoneyTyagii/cleanclone/actions/runs/51355906712) on `007d37c` and [merged main run](https://github.com/HoneyTyagii/cleanclone/actions/runs/51598799096) on `ff15889` each recorded **229 hosted passes** (209 ordinary and 20 browser), zero failures and zero skips. The capability inventory ran zero isolation tests and reported trusted verification blocked. The 73 Podman tests belong only to the local total of 302. These runs followed the M6 baseline above.

- **Ordinary tests** passed 209/209, including the ten original failures and eleven additional controls. Loaded JavaScript coverage rose from 79.61% to 80.90% lines, 86.36% to 86.91% branches and 86.46% to 87.40% functions under the same ordinary-suite instrumentation. Browser and container execution are measured separately.
- **Offline browser** passed 20/20. A separate loopback and offline retest covered all five demos, JSON and HTML downloads, CSP and 160 responsive states. Chrome reported zero page overflows and zero selected axe A/AA violations. Two builds matched byte for byte. HTML grew by 279 bytes to 235,328 bytes, or 44,996 bytes with default gzip. Dependency audit reported zero vulnerabilities.
- **Static scans** used the same 12 full SHAs above twice. Both rounds matched exactly with no target execution. Eleven reports were byte-identical to baseline. CleanClone retained the identical snapshot digest and five matching runtime declarations. Its two false blockers disappeared, leaving incomplete coverage for setup, health and project structure ambiguity. The classification counts stayed at three complete, seven acquired incomplete and two rejected. All 15 local fixture scan reports matched the original bytes.
- **Timing** for local CLI scans was 0.18–0.24 s, median 0.20 s versus 0.23 s, with 105,332–106,720 KiB maximum RSS. Public scans took 0.76–4.97 s, median 1.385 s versus 1.655 s, with 135,324–143,436 KiB maximum RSS. Network and scheduling variance preclude a speedup claim.
- **Trusted local integration** passed all 73 tests together in 432.84 s with host peak RSS of 111,796 KiB. The original 69 took 377.85 s separately in the discovery pass. The additional four synthetic workflows now run in the same suite. The engine timer expired after 90.927 s. The worker retained rootless Podman, enforcing SELinux, seccomp and cgroup v2.
- **Distribution rehearsal** installed 34 locked packages with scripts disabled and a fresh npm cache in a separate extraction path containing a space. The extracted implementation passed all 209 ordinary and 20 browser tests again and rebuilt the identical standalone HTML. These repeats do not increase the distinct count.

### Fixture retest and recovery

The corrected suite passed **302 distinct tests** (209 ordinary, 20 browser, 73 Podman), with zero failures, skips or cancellations. The 276 original tests and four additional closed-profile tests are included. The remaining 22 are the ten original defect reproducers and twelve supplementary controls.

One extra repeat received SIGTERM before completing. Its results were excluded. An exited managed container and recovery journal remained. The next invocation reconciled ownership and removed the interrupted container without bypassing the lock. The abandoned test copy matched the original bad-health fixture and was moved outside the test area. Both extra rounds were run to completion after the interruption.

| Corrected workflow in seconds | Round 1 | Round 2 | Round 3 | Median |
| --- | ---: | ---: | ---: | ---: |
| already-correct | 5.17 | 4.98 | 5.75 | 5.17 |
| stale-script | 8.67 | 7.25 | 7.29 | 7.29 |
| missing-lock | 10.29 | 11.90 | 11.40 | 11.40 |
| undeclared-import | 1.54 | 1.49 | 1.54 | 1.54 |
| bad-health | 35.46 | 35.22 | 35.10 | 35.22 |

All 15 evaluations matched the baseline source digests, patch digests, verdicts, reasons and exits. The scanner edits changed the execution environment digest as intended. Fresh local test approvals were used. The three completed rounds shared one environment digest and matching per-operation digests. All 39 distinct final-report attempts confirmed cleanup. Final inspection found zero managed containers, volumes, journals or temporary evaluation directories. Only the reusable lock remained.

**Engineering verdict — all four findings resolved in the tested profile.** The 19 fixture files match the discovery tree. The proposed distribution inventory adds the system report, one sanitized UI screenshot and both Stage 4 test files, for 109 paths subject to review. Hosted checks cover ordinary and browser behavior. Their inventory job cannot qualify the worker.

## Coverage limitations and release decision

The scanner targets single-package projects under Node 24 semantics. It does not emulate every older runtime, native addon, custom loader or flag. Computed loaders, nested package boundaries, complex lexical shadowing and indirect runtime configuration can require manual review. README extraction is heuristic. Put explicit prerequisites in prose or manifest fields rather than relying on fenced commands. The portable viewer accepts the scanner’s bounded word-character response keys and rejects sensitive-looking ones.

The static corpus and focused synthetic cases are not representative of every Node project. Static analysis cannot establish runtime success, arbitrary code safety, full module/data-flow resolution or package registry availability. The runtime profile supports only explicitly trusted local template services. Public GitHub project execution, external dependencies, custom loaders and unsupported lifecycle behavior remain excluded. The dashboard validates evidence consistency and cannot authenticate imported reports. Conservative text/path filtering can redact values such as a non-/health route. A valid output may still need human review before sharing.

Preserve the closed worker policy. Owner licensing and release-version decisions remain pending. Independent release qualification requires an approved final SHA, independently reviewed execution image and dedicated worker, protected external operation-specific grants and three qualifying evaluation rounds under the [release procedure](release-readiness.md#independent-release-qualification). All Stage 4 test grants were for reviewed synthetic local experiments. No independent release pass is claimed.
