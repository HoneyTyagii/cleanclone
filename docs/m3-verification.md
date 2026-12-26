# M3 verification amendment

Decision before implementation, 18 December 2026. The [M1 amendment](m1-amendment.md) admits only a synthetic CommonJS control. It cannot establish the fixture outcomes. Extend the closed-template approach solely for explicitly trusted local snapshots. Keep remote input static. Arbitrary repository execution and inference of safety from the scanner alone remain blocked.

Admit a reviewed ESM loopback service template with a numeric status and optional literal unresolvable package import for failure reproduction. Restrict the other inputs to a private dependency-free manifest with a single direct start script, optional consistent v3 root lock and a single documented install, launch and frozen GET contract. Reject additions, hooks, ambiguous commands and custom loaders. Preserve normal npm lifecycle semantics for ci and startup. Use script suppression only for separately approved offline lock preparation. The template excludes delegation throughout startup, service and termination by construction. Default SIGTERM termination of this ESM service requires observed signal termination and an empty tree.

Reuse M1 preflight, journal, ownership, resource controls and output limits. Transfer reviewed inputs only after host checks and materialize only after internal checks. Bind each operation to the source digest, exact workspace, commands, contract, patch and worker profile. Replay the baseline on each approved invocation so stale reports cannot authorize later steps. Generate a missing lock only with a distinct grant and validate exact expected output. Require independent patch approval and two clean candidate attempts. For an unchanged healthy original, count baseline as the first attempt. Keep failure evidence and require confirmed cleanup and source integrity. See the [validation workflow](validation-workflow.md).

## Local workflow

Use the [setup and CLI examples](../README.md#local-repair-verification). The required image ID names a trusted local scratch image. Run `verify` with a dedicated directory containing only regular, non-executable UTF-8 inputs up to 4 KiB each. Extra directories, including Git metadata, block execution. Scan larger repositories with `scan`.

The executable template in [repair.js](../src/repair.js) fixes the complete program except a numeric HTTP status and one optional bare import. The private manifest must have a simple lowercase name, numeric version and only `start` running `node app.mjs`. The underlying M2 parser must recover a single `npm ci`, an explicit start or missing script, and the loopback health contract. Verification requires exactly one closed Markdown code block with two adjacent command lines. Use a bare fence or mark it `sh`, `bash` or `shell`. Include the complete inline endpoint `GET http://127.0.0.1:3210/health`, HTTP 200 and `{"ok":true}`. Use a single affirmative paragraph on one line, as shown below.

~~~text
Check `GET http://127.0.0.1:3210/health`. Expect HTTP 200 and `{"ok":true}`.
~~~

The example shows the paragraph text. Keep it outside the command fence. Alternative statuses, negation, query strings and fragments fall outside this exact service contract. Additional command blocks, shell steps inside the block and unrelated inline code are unsupported. Prose is not a supported command language.

Both corrections use the original and candidate text to generate a unified diff. Before proposing it, apply the diff in memory with zero fuzz and no line-ending conversion. Require byte equality with the candidate and equality of the entire file map. The original directory stays read-only.

| Stage | Required review | Evidence |
| --- | --- | --- |
| Plan | Inspect source, worker and `plans.baseline` | Exit 2, approval required |
| Baseline | Pass the exact execution digest with `--trust` | Replay the original failure or repeat a healthy baseline |
| Missing lock | Review `plans.generate` and pass its digest with `--generate` | Offline npm lock-only output must match the predicted root-only bytes |
| Repair | Review `candidate.diff` and pass `plans.candidate.executionDigest` with `--approve` | Two freshly isolated copies of the same correction |

For a missing lock, review the result of each command before supplying the next grant.

```sh
node src/cli.js verify examples/missing-lock --image "$probe_image" --plan
node src/cli.js verify examples/missing-lock --image "$probe_image" --trust "$baseline"
node src/cli.js verify examples/missing-lock --image "$probe_image" --trust "$baseline" --generate "$generation"
node src/cli.js verify examples/missing-lock --image "$probe_image" --trust "$baseline" --generate "$generation" --approve "$candidate"
```

Each invocation reconstructs its evidence. The last command repeats baseline and generation before the candidate pair. The reports use canonical JSON SHA-256 digests for structured inputs and diff strings. The source fingerprint follows the [M2 byte and mode rules](m2-analysis.md). Operation grants can be reused for identical local plans. A changed source, tool build, environment, operation or patch requires fresh review.

## Evidence and failure handling

The container helper and supervisor check controls before transfer. A fixed writer reads the reviewed data from stdin, compares its digest and atomically publishes the payload in private tmpfs. The helper checks the workspace before and after installation and after shutdown. The supervisor reacquires the original around operations. The same M1 lock and durable journal protect every container. Cleanup uncertainty stops progression. The next eligible invocation attempts ownership-checked recovery before launch.

Inspect `runs` for per-operation identity, timestamps, effective limits, npm results, observed digests, output counts, attributed HTTP samples, shutdown and cleanup. A skipped probe follows a failed install or launch. The service must own the listener and accepted connection for each fresh GET. The helper recognizes the reviewed server's single-chunk boolean JSON response. Require three consecutive matches spanning at least one second inside 15 seconds. Stop after a controlled SIGTERM with an empty process tree. A persistent non-200 status takes precedence over body mismatch.

Exit 0 requires a verified unchanged or repaired pair. Exit 1 records a reproduced unsupported repair or consistent contract failure. Exit 2 covers missing grants, unsafe or unsupported inputs, cleanup uncertainty and inconclusive evidence. Exit 3 covers invalid usage and internal errors. The closed template excludes arbitrary service programs, alternative HTTP implementations, dependencies, project hooks and CI grants. Static inspection remains available independently.

## Initial local measurements · 18 December 2026

Node v24.22.3, npm 11.19.1 and rootless Podman 6.2.1 on Linux with enforcing SELinux. The 108 unit and static tests, 46 M1 integration tests and 9 M3 integration tests passed with zero skips. The 163 distinct tests include all 143 previous cases. Run the [integration commands](../README.md#local-repair-verification) serially on a dedicated worker. Fixture tests check reviewed source fingerprints before issuing test grants. The CLI makes its selection from contents and M2 findings.

| Original input | Reproduced baseline | Approved outcome |
| --- | --- | --- |
| already-correct | Successful install, launch and readiness | Two unchanged clean passes, exit 0 |
| stale-script | npm reported the missing script and exited 1 | One README line replaced, two ready attempts, exit 0 |
| missing-lock | npm ci exited 1, probe skipped | Baseline trust alone blocked generation with exit 2. Separate generation and repair approvals produced two ready attempts, exit 0 |
| undeclared-import | Launch exited 1 with ERR_MODULE_NOT_FOUND | Manual review required, zero candidate runs, exit 1 |
| bad-health | npm reported the missing script and exited 1 | Both corrected launches served 503 and false health, exit 1 |

The first regression run caught two issues. A registry dependency received a generic lifecycle reason, and the validator accepted an inconsistent exit code with SIGTERM. Both cases now have explicit checks. The first integration run passed eight of nine cases. During an injected removal failure, the next blocked invocation incorrectly counted journal recovery as an attempt. The corrected test records one launch across both invocations, followed by successful reconciliation. A separate drift test stopped before the second launch. Tests also rejected reused grants across different sources and operations. Both generated diffs applied with ordinary `git apply` in temporary copies.

Three evaluations per fixture reproduced all five classifications under one environment digest. The 15 final reports contained 39 distinct attempts with confirmed cleanup, excluding intermediate approval calls. The execution digest for each operation matched across repeats. All 18 healthy attempts recorded three attributed responses spanning 1,031–1,035 ms. Each of the six failing health attempts recorded 29 attributed 503 responses. All 19 fixture files matched `ede1241` byte for byte. The final rootless inventory contained zero containers, volumes or pending recovery journals. SELinux remained enforcing.

## Independent review corrections · 18 December 2026

The first 18 targeted regressions all failed before correction. Two additional checks cover M2 endpoint extraction and mutation of a real successful report.

| Finding | Reproduction | Acceptance check |
| --- | --- | --- |
| Instruction fidelity | A query suffix disappeared or an extra shell step was omitted | M2 reports an ambiguous endpoint. Verification rejects the unsupported plan before approval. |
| Evidence integrity | String controls could pass and readiness could coexist with a failed earlier phase | Reject non-Boolean controls, conflicting phase results, mismatched digests and duplicate attempts. Validate each prospective success against the [success schema](../src/verify.schema.json) and cross-check it against the plans and ordered runs. |
| Patch fidelity | A synthetic context line made an EOF patch inapplicable | Reject unclosed fences. Apply patches with Git in temporary copies, including LF and CRLF closing fences without a final newline. Compare resulting bytes. |
| HTTP classification | An attributed 204 lacked JSON and was reported as an ownership failure with skipped phases | Record launch and probe attempts separately. Classify status first and retain only recognized Boolean bodies. Persistent 204 and 503 must fail with `status_mismatch`, exit 1. |

The success schema is bound to the worker digest. Earlier grants require renewed review. Blocked, failed and inconclusive reports retain partial evidence and cannot earn exit 0.

After correction, 125 unit and static tests, 46 M1 integration tests and 12 M3 integration tests passed with zero failures or skips. All 163 earlier tests remain in the 183-test suite. An offline clean install also passed the 125 unit and static cases. The five workflows repeated the table above under one environment digest. The final reports contained 13 distinct runs with confirmed cleanup. The six healthy attempts each recorded three responses over 1,032–1,034 ms. Both failing health attempts recorded 29 attributed 503 responses. The separate 204 control exited 1 and malformed second-run controls exited 2. All 19 original files matched the discovery commit. No containers, volumes or pending recovery journals remained. SELinux stayed enforcing.
