# Stage 5 independent engineering review

**24 December 2026 · Request changes before release.** Reviewed main at `ff15889b163025e1439c6299c2af3f41c5b13399` on `review/stage-5-independent-audit`. Two P1 findings affect the meaning of verification. A plan can silently select one of two documented outcomes, and the portable viewer accepts mutually impossible attempts as Verified. Both reproduce without running a target or changing a grant. The local closed-profile tests remain useful evidence for their tested inputs.

## Method and evidence

I traced the [original requirements](requirements.md), [acceptance thresholds](success-criteria.md), [architecture](architecture.md), [review decisions](review-resolution.md) and [security model](security-model.md) through the implementation, tests and [system report](system-test-report.md). The [M1 amendment](m1-amendment.md) and [M3 amendment](m3-verification.md) govern execution. The original planning diagrams and script-suppression proposals predate those decisions.

I ran native Codex review against the merge commit in read-only mode. Its diff review identified two static regressions, independently reproduced below. I reviewed the integrated paths beyond that diff, including the runner, probe, report projection, release gate and workflows. Experiments used temporary copies of known inputs, static scans, plan-only calls and offline Chromium. I changed individual fields on copies of a genuine v2 report and used the untouched report as a control. No analyzed project code ran. No execution or release grants were issued.

| Evidence | Result |
| --- | --- |
| Local Node 24.22.3, npm 11.19.1, Linux | Fresh coverage run passed 209 ordinary tests. Rebuilt the viewer and passed all 20 browser tests. No failures or skips. |
| Ordinary source coverage | 80.90% lines, 86.91% branches, 87.40% functions. The measurement covers loaded JavaScript. Browser and container execution have separate tests. |
| Trusted local worker | Reviewed the Stage 4 log for 73 serial integration passes and the three-round results. Those runs bring the Stage 4 total to 302. This review did not repeat the Podman suite. SELinux was enforcing and the managed container listing was empty. |
| Hosted evidence | [PR run](https://github.com/HoneyTyagii/cleanclone/actions/runs/51355906712) and [main run](https://github.com/HoneyTyagii/cleanclone/actions/runs/51598799096) each passed 209 ordinary and 20 browser tests. The main run matches the reviewed SHA. The inventory job blocked trusted verification. |
| Inputs and distribution | All 19 fixture files matched the discovery tree. The [release inventory](../tools/release-files.txt) explicitly selects 109 paths. Stage 4 recorded two matching builds and a fresh archive install. The review document is outside that inventory. |

## Requirements satisfaction

| Requirement | Assessment | Evidence and limits |
| --- | --- | --- |
| F1 · acquisition | Met within scope | [acquire.js](../src/scan/acquire.js#L86-L184) checks descriptor-relative reads and identities. The [remote path](../src/scan/acquire.js#L314-L387) resolves a full SHA, restricts redirects and bounds archive expansion. Tests cover swaps, links and malformed tar streams. Concurrent editing still requires a stable copy. |
| F2 · instructions | Partial | The parser captures ordered steps and locations. Alternative HTTP outcomes can be reduced to a single expectation. See A1. |
| F3 · dependencies | Partial | All five original discrepancies have regression cases. Literal imports, lock metadata and script selection work for the documented cases. Local lexical bindings can be misread. See A3. |
| F4 · compatibility | Partial | Target, engine and version-file comparisons are implemented. A fenced prerequisite disappears, and a response with no body can appear consistent. See A4 and A5. |
| F5 · reporting | Partial | The CLI separates static coverage from execution. The viewer preserves Boolean response fields and offers offline exports. Evidence consistency and raw metadata handling need work. See A2, A6 and A7. |
| F6 · minimal repair | Met for supported changes | [repair.js](../src/repair.js#L86-L108) checks exact patch application. The source stays intact. Lock generation and candidate replay require distinct approvals. An undeclared import requires manual review. |
| F7 · authorized isolation | Met for the closed profile | [runner.js](../src/runner.js#L198-L260) serializes recovery and validates the worker. The [operation digest](../src/operation.js#L14-L47) binds the source, workspace, contract, commands and patch. Stage 4 exercised stale approvals, limits, cleanup and restart. |
| F8 · verification | Partial | The live runner requires fresh attempts, matching outcomes and cleanup. The imported evidence path can credit impossible timing. See A2. |

The [Stage 4 record](system-test-report.md#fixture-retest-and-recovery) reports 15 completed evaluations, 39 distinct final-report attempts and confirmed cleanup. The interrupted repeat was recorded separately. The five examples establish the intended decisions for this template. They provide no population accuracy or time-savings estimate.

## Findings and reproduction

Use a temporary directory outside the checkout. For the README and source cases, copy `examples/already-correct` into a separate directory per case. Run `node src/cli.js scan "$case_dir" --json --out "$fresh_output"` with a new output path each time. For plan tests use `node src/cli.js verify "$case_dir" --image "$reviewed_local_image" --plan` on the reviewed worker. The unchanged control returned scan exit 0 and plan exit 2 with `approval_required`, zero runs and expected status 200.

### A1 · P1 · Ambiguous readiness can enter an approval plan

In README line 10 replace `HTTP 200` with `HTTP 200 or 503`. The scan returned complete, exit 0. The plan returned `approval_required` with status 200 and zero runs. Replacing “Check” with “Do not check” and “Expect HTTP” with “Never expect HTTP” also produced a 200 plan. A control using `HTTP 200 or HTTP 503` blocked at planning.

[analyze.js](../src/scan/analyze.js#L118-L157) captures the first status and skips intervening text. [repair.js](../src/repair.js#L65-L84) counts repeated HTTP labels but accepts an unqualified alternative or negated instruction. This lets a reviewer approve a plan that differs from the published task. The experiment establishes plan admission only.

Require a single affirmative, unambiguous health statement before requesting approval. Reject alternatives and negations with a specific diagnostic. Test both spellings, the negative form and the original affirmative control. Require zero attempts and no baseline plan for rejected cases.

### A2 · P1 · Impossible attempts retain a Verified verdict

Use a copy of a successful current-format repair report with `approvalFormat` equal to `verify-m3-v2`. Set `runs[1].finished = runs[1].started`. Leave all other fields and digests intact. Run `node src/cli.js report copy.json` and import the JSON into the offline demo. The shared validator returned true, rendering exited 0, the badge showed Verified and the downloaded JSON still claimed verification. The run recorded samples at 218, 735 and 1,253 ms despite zero elapsed wall time.

Separately, a finish in 2000 and identical start/finish windows for the two candidate attempts both passed. The untouched report also passed. This is a contradiction within the evidence itself. The [success schema](../src/verify.schema.json#L99-L127) requires strings, and [verifiedReport](../src/evidence.js#L302-L361) checks IDs and phases without ordering the attempts. [data.js](../src/dashboard/data.js#L181) uses that validator. The independent [release gate](../tools/evaluations.mjs#L164-L170) already checks chronological order.

Share timestamp and sequence checks across the CLI, dashboard and release gate. Reject malformed, reversed and overlapping windows. For successful probes require a duration compatible with the measured span, accounting for clock precision. Treat clock anomalies as inconclusive. Add negative tests for raw and projected reports and preserve genuine historical controls. This finding concerns report validation. The experiment did not bypass isolation or obtain a live verdict.

### A3 · P2 · Local bindings trigger missing CommonJS warnings

Remove the health paragraph and replace the ESM entry with `function read(module) { return module.id }`. The scanner returned exit 2 with `unsupported_import`. Changing the parameter to `x` while leaving `module.id` produced the same result. Only the second reference lacks a binding.

The [binding helper](../src/scan/javascript.js#L16-L28) and [identifier visitor](../src/scan/javascript.js#L703-L719) use top-level names for nested references. Track lexical bindings for parameters, blocks and catch variables. Test a shadowed identifier alongside a genuinely unbound sibling. Avoid suppressing every reference to a name based on one nested declaration.

### A4 · P2 · Explicit requirements in text fences disappear

Replace the introductory Node sentence with a Requirements heading, a fenced `text` block containing only `Node.js 22`, then the existing setup block. The default Node 24 scan returned exit 0 and an empty requirements list. Moving the same line to prose returned exit 1 with `node_conflict`.

[analyze.js](../src/scan/analyze.js#L32-L40) marks every code block and [the version pass](../src/scan/analyze.js#L244-L275) skips them all. Recognize standalone declarations in a prerequisite section or mark ambiguous evidence incomplete. Keep the Stage 4 CLI flag and lock-format controls.

### A5 · P2 · Static HTTP analysis overlooks a bodyless status

Change the service constant to 204 and the documented expectation to HTTP 204 with `{"ok":false}`. The scan completed with zero findings. The closed planner correctly blocked this contract. [javascript.js](../src/scan/javascript.js#L234-L263) compares the object passed to the serializer without considering response framing. A 204 cannot deliver that JSON body.

Report an incompatible or uncertain contract for bodyless statuses. Add a 204 control alongside the existing 200 and 503 examples. Keep the separate [runtime classification test](../tests/verify.integration.js#L257-L293).

### A6 · P2 · Failed reports can contradict their own response evidence

On a fresh copy of the same v2 success report set verdict to `failed`, exitCode to 1, reason to `status_mismatch` and both candidate outcomes to `status_mismatch`. Leave the probe fields and all six attributed HTTP 200 responses intact. The CLI rendered it and the timeline labeled both attempts Status mismatch. The [failure branch](../src/dashboard/data.js#L192-L219) checks the outcome labels without validating their phases.

Reuse [validPhases](../src/evidence.js#L12-L120) for conclusive failures. Require matching probes, responses and cleanup. Keep a distinct partial-report path for blocked or interrupted operations. The independent gate already checks expected failures against externally supplied inputs.

### A7 · P2 · Raw scan output retains credential-shaped filenames

Add a harmless file named `ghp_synthetic_canary` and an example assignment `API_KEY=synthetic-private-value` in a temporary copy. The value was absent from JSON. The filename appeared in stdout and the persisted path list. The viewer redacted it. [acquire.js](../src/scan/acquire.js#L65-L78) carries paths into the snapshot and [index.js](../src/scan/index.js#L199-L202) publishes them directly. This differs from the [reporting policy](security-model.md#failure-handling-and-reporting).

Keep the original digest input intact. Filter recognized sensitive markers before publishing path metadata, or explicitly document the raw report as private and restrict portable exports. Test stdout, saved JSON and HTML with synthetic markers. This test used no real credentials.

### A8 · P2 · Stage 4 hosted test total is missing

The [corrected measurements](system-test-report.md#corrected-measurements) give 302 local tests. The earlier hosted paragraph describes M6. Add the Stage 4 PR and main run links and **229 hosted passes per run** with zero skips, 209 ordinary and 20 browser. State that inventory performed zero isolation tests. The [README](../README.md#automated-checks) also points readers to the older M5 totals. Preserve dated baselines and link the current results separately.

### A9 · P3 · Clarify lifecycle documentation

[validation-workflow.md](validation-workflow.md#replay-and-probe) still specifies suppressed lifecycle scripts in step 2. The [closed policy](../src/closed.js#L32-L48) uses ordinary offline ci and start. The [M3 amendment](m3-verification.md) reserves suppression for lock generation. Mark the old step as superseded or update it so the operator can reconstruct the actual approved command.

## Architecture, test quality and competition assessment

The separation between static snapshot intake, closed planning, isolated replay and offline rendering is a practical design choice. The shared hashing and phase checks reduce drift. The most valuable maintenance change is to consolidate the overlapping evidence checks in the viewer, CLI and release gate. The large scanner and runner already have identifiable boundaries. A rewrite would add risk without addressing these reproductions.

The runner checks image identity, rootless mode, enforcing SELinux, pinned seccomp, cgroup ancestors and effective limits. [Probe code](../src/probe.mjs#L104-L199) attributes both listener and accepted socket. [Closed replay](../src/closed-probe.mjs#L151-L231) checks the process chain, sustained readiness, shutdown and workspace integrity. The [integration tests](../tests/podman.integration.js) exercise actual resource limits and recovery alongside fault injection. The [mandatory reporter](../tools/mandatory.mjs) rejects missing summaries and skips. Hosted jobs use pinned actions, read-only permissions and disposable workers. No isolation escape or grant bypass was observed in this review.

The strongest demonstration is the contrast between a one-line startup repair and persistent 503 responses. At 390 px I followed all five guided steps, switched to Failed HTTP readiness and expanded Repair run 1. The page showed 29 HTTP 503 responses and remained 390 px wide. Recorded evidence is labeled. The sequence is clear enough for the proposed one-minute walkthrough, though I did not time a narrated presentation. Existing keyboard checks and automated accessibility results cover Chromium. Manual assistive technology testing remains open.

The [research comparison](research.md) supports a useful distinction from environment provisioning and dependency linting. CleanClone ties the proposed edit to the original contributor task and shows why launch alone is insufficient. For a judge, the clearest framing is broad static triage with a deliberately narrow live proof. The sample does not establish market uniqueness.

## Deferred scope and release decision

General repository execution, private registries, remote execution, arbitrary lifecycle tracing, monorepos and new package managers remain outside the MVP. Imported reports cannot establish producer identity. The findings above concern consistency, supported inputs and documentation.

**Engineering verdict — request changes.** Correct A1 and A2 before release, rerun their positive and negative controls, and address the P2 gaps. Independent qualification remains a separate decision. The [release procedure](release-readiness.md#independent-release-qualification) requires an approved final revision, reviewed image, dedicated worker, externally supplied operation-specific grants and three qualifying rounds. Owner licensing and version decisions remain open.

## Stage 5 resolution matrix

**24 December 2026 · follow-up on the reviewed revision.** The findings and original verdict above describe `ff15889`. The changes below address those reproductions. The [scanner and report tests](../tests/stage5.test.js), [external gate tests](../tests/evaluations.test.js) and [offline browser tests](../tests/dashboard.browser.js) exercise the corrections.

| Finding | Before | Correction and observed control |
| --- | --- | --- |
| A1 · P1 | Alternatives and negations yielded a 200 plan. | [Instruction parsing](../src/scan/analyze.js) matches the whole assertion. [Planning](../src/repair.js) requires a visible, standalone paragraph. Eight ambiguous variants returned `health_ambiguous`, empty plans and zero attempts. The affirmative short form with CRLF remained eligible. |
| A2 · P1 | A 1,253 ms sample fit a purported zero-duration success. Reversed and overlapping attempts also passed. | The [shared checks](../src/evidence.js) require canonical UTC timestamps, positive duration, ordered intervals, samples within the attempt and at least 500 ms between attributed responses. One millisecond accommodates rounding. Adjacent windows may touch. The untouched v2 control rendered Verified. Each impossible mutation was rejected by the CLI with exit 3. Offline rejection preserved the prior valid JSON and HTML downloads. |
| A3 · P2 | A parameter named `module` looked unbound. | The [AST pass](../src/scan/javascript.js) tracks function, block, loop and catch bindings including destructuring. Bound references produced no finding. An unbound sibling still produced `unsupported_import` on its own line. A shadowed CommonJS loader no longer invents an import. |
| A4 · P2 | A fenced Node 22 prerequisite vanished. | Recognize standalone declarations in plain text fences under requirements or prerequisites headings. Node 22 and npm below 10 produced conflicts on line 4. Example sections, CLI flags and lock format notes produced no runtime blockers. |
| A5 · P2 | A serializer call appeared to prove a JSON body on HTTP 204. | The static response model treats 204, 205 and 304 as bodyless. Matching 204 and 304 JSON claims yielded `health_mismatch`. An accurately documented 503 response with a Boolean body stayed consistent. |
| A6 · P2 | Six healthy responses could be relabeled as status failures. | The CLI and viewer validate the complete failure sequence, plans, comparison, phase evidence, isolation and cleanup. Relabeled successes, missing attribution and contradictory responses failed validation. The recorded 503 and manual-review reports round-tripped. Partial blocked or interrupted reports retain their own path. |
| A7 · P2 | Raw path lists exposed the synthetic marker. | The scanner and viewer share [publication filtering](../src/privacy.js). Four synthetic credential patterns disappeared from stdout, saved JSON and HTML. The digest still matched the original snapshot. A separate test covers entry and diagnostic paths plus human output. |
| A8 · P2 | The report gave the local total without the Stage 4 hosted count. | The [corrected measurements](system-test-report.md#corrected-measurements) and [README](../README.md#automated-checks) distinguish the earlier baselines. Checked both hosted logs, each with 229 passes, zero skips and zero isolation tests. |
| A9 · P3 | Step 2 still prescribed suppression during replay. | The [workflow](validation-workflow.md#replay-and-probe) now matches all five generated plans. Normal offline ci and startup preserve lifecycle semantics. Only separately approved lock generation uses `--ignore-scripts`. |

### Focused acceptance and limitations

Before production edits, 38 of the first 41 new cases failed. Four more controls exposed a split negation, a separate alternative, implausibly close samples and an exported binding. Replaying the private v2 experiment also exposed inconsistent target or entry metadata. Two additional tests reproduced that discrepancy on successful and failed imports. All 47 additional tests passed after correction. All 302 existing tests retain their assertions. Two existing fault injections now wait for the full probe window they simulate. Their assertions and the separate real probe tests are unchanged.

The measured ordinary-suite coverage was 81.86% lines, 87.84% branches and 88.60% functions over loaded source JavaScript. Browser and container execution remain separate. Three static scans per fixture returned identical JSON within each group. The five original dashboard recordings are unchanged.

The accepted README grammar is deliberately narrow. Unsupported phrasing needs clarification. Lexical binding recognition does not prove runtime reachability. Text filters recognize patterns and cannot certify an arbitrary report safe to share. Review it before publication. Wall-clock anomalies prevent conclusive execution results. Historical reports retain opaque approvals and the original provenance warning. A consistent import cannot authenticate its producer.

### Engineering retest

| Local suite | Passed | Failed / skipped / cancelled |
| --- | ---: | ---: |
| Ordinary, CLI and static analysis | 255 | 0 / 0 / 0 |
| Rootless Podman, serial | 73 | 0 / 0 / 0 |
| Offline Playwright | 21 | 0 / 0 / 0 |
| **Distinct total** | **349** | **0 / 0 / 0** |

The serial suite included round one. Two further runs of the [five workflows](../tests/verify.integration.js) brought the total to 15 evaluations under one environment digest. Source and patch hashes, exit codes and verdicts matched Stage 4. The changed implementation produced a new environment digest. Each operation matched across rounds. All 39 distinct final-report attempts confirmed cleanup.

- The healthy project passed unchanged. The stale launch and missing lock repairs each passed twice per round. The missing lock remained blocked until generation approval, with a separate approval for the patch. The 18 healthy attempts sustained readiness for 1,032–1,040 ms.
- The undeclared dependency required manual review. Both repaired launches in each failed-health evaluation returned 29 attributed HTTP 503 responses apiece. No failed repair verified.

An extracted rehearsal installed 34 locked packages with scripts disabled and an empty npm cache. The ordinary and browser suites passed again, and both artifacts rebuilt byte for byte. Repeated tests do not increase the totals. Dependency audit reported zero vulnerabilities. The revised public inventory contains 112 paths, including this review, the shared filter and the new test file.

**Initial retest verdict at `c2151b6` — superseded for A1.** The first retest passed its eight ambiguous cases. The follow-up below reopened A1. Local tests use reviewed synthetic inputs. Hosted capability inventory provides no trusted execution evidence. Independent release qualification and the owner decisions described above remain outstanding.

## A1 follow-up after independent acceptance

**25 December 2026.** The first correction checked the entire GET line, counted explicit HTTP labels and recognized a few line prefixes. It overlooked unlabelled status expectations elsewhere in the README. Counting labels also made a single error example look like a competing requirement.

To reproduce, copy the healthy project to a temporary directory. Append a blank line and one statement below to a fresh copy of its README. Compare `scan --json` and `verify --plan` using the [local verification procedure](m3-verification.md#local-workflow). Planning needs no grant.

| Appended paragraph | First correction at `c2151b6` | Follow-up |
| --- | --- | --- |
| A 503 is also acceptable. | Complete scan and a 200-only approval request | Incomplete scan, `health_ambiguous`, blocked before approval |
| Never expect a 200 response. | Complete scan and a 200-only approval request | Incomplete scan, `health_ambiguous`, blocked before approval |
| If HTTP 503 appears, check the logs and retry. (under Troubleshooting) | Incorrect ambiguity warning | Complete scan with the original 200 contract |
| Original affirmative instructions | Complete scan with status 200 | Complete scan with status 200 |

The [parser](../src/scan/analyze.js) takes the contract from the strict GET assertion and checks surrounding Markdown prose in either order. It follows headings, list introductions and soft line breaks. It compares status choices and negations against the required outcome. A troubleshooting heading can contain a conflicting acceptance rule, while an explanation of an unrelated route error can coexist with the primary check. Ambiguity leaves the status and path unset. The existing execution gate requires complete coverage.

Both reported reproductions failed in [permanent tests](../tests/stage5.test.js) before production edits. The first 20 controls exposed 16 failures. Further controls caught additional cases, including an inverted interpretation of status 200 that the intermediate parser misclassified as an error explanation. The final 39 added cases cover 25 rejections and 14 permitted controls. Each rejection checks both analysis and CLI planning, including empty plans, zero attempts and no candidate. A separate 64-case comparison varied paragraph order and line endings. All passed.

The grammar targets simple English readiness statements. It cannot interpret every idiom, arbitrary markup or implied condition. Keep the affirmative GET instruction on one line and review ambiguous requirements manually.

A direct CLI comparison used the reviewed local image and fresh copies on both revisions. The two contradictory inputs previously yielded an actionable baseline digest with `approval_required`. Both now exit 2 with `lifecycle_unsupported` and the specific `health_ambiguous` diagnostic. The blocked reports have empty `plans` and `runs`. The healthy and troubleshooting controls both reached `approval_required` with status 200.

The local retest passed **388 distinct tests** including the original 349. Ordinary tests passed 294/294 with 82.24% line, 88.30% branch and 88.85% function coverage over loaded JavaScript. Offline Playwright passed 21/21 and serial rootless Podman passed 73/73. All three suites recorded zero failures, skips and cancellations. The final interpretation change landed during the independent M1 timer, before the first test using the readiness parser. The pre-run checksum guard stopped the repeat loop after the suite. The final parser and test hashes were checked before both additional rounds.

**Focused verdict — A1 resolved for the tested readiness grammar.** The three rounds reproduced all 15 fixture outcomes under one new environment digest. The 39 distinct final-report attempts confirmed cleanup. The 18 ready attempts spanned 1,033–1,040 ms each. Each of the six mismatches recorded 29 attributed 503 responses. SELinux remained enforcing. Final inspection found zero managed containers, volumes or recovery journals. The 19 original files match the discovery tree. These local test approvals carry no independent release authority.
