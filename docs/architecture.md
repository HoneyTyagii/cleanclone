# CleanClone MVP architecture

> The [M1 amendment](m1-amendment.md) covers the synthetic control. The [M3 amendment](m3-verification.md) allows normal npm lifecycle execution for a second closed local template with operation-specific approvals. General project execution remains blocked.

The MVP answers one question for a single-package Node.js 24 service using npm. Can a contributor follow the README from a clean snapshot and obtain the documented HTTP response? The release target is 7 January 2027. This design implements the [Stage 1 requirements](requirements.md) within the [security boundary](security-model.md).

## Components and data flow

```mermaid
flowchart TD
    G[Public GitHub URL] --> A[Resolve SHA and fetch bounded archive]
    L[Local directory] --> S[Immutable file snapshot and digest]
    A --> S
    S --> P[Parse README, manifests and source]
    P --> F[Findings and proposed changes]
    F --> R[Versioned JSON report]
    F --> T{Local snapshot and explicit trust?}
    T -->|No| R
    T -->|Yes| V[Policy and runner preflight]
    V -->|Blocked| R
    V -->|Allowed| B[Rootless Podman baseline]
    B --> C[Review candidate and compare clean runs]
    C --> R
    R --> H[Offline interactive HTML]
    R --> D[CLI summary and exit status]
```

The Node.js CLI coordinates small in-process modules. The static analyser takes file bytes and target metadata. Only the acquisition module contacts GitHub. Only the trusted runner invokes Podman. The reporter accepts sanitized data and has no runner access. No server, hosted account or database is required.

## Proposed CLI

| Invocation | Contract |
| --- | --- |
| `cleanclone scan https://github.com/OWNER/REPO --ref REF` | Resolve a public ref to a commit, fetch by SHA and analyse statically. Default to the repository’s default branch. |
| `cleanclone scan ./service --target-node 24 --out ./reports` | Read a local tree and emit the snapshot digest, evidence and possible corrections. |
| `cleanclone verify ./service --trust EXECUTION_DIGEST` | Require the reviewed execution digest and display the exact actions. Replay the supported baseline. Block missing-lock repair by default. Require explicit approval before generating a lock and separate approval before verifying the resulting diff. |
| `cleanclone report ./reports/report.json` | Validate the schema and render a local HTML file without reading the project again. |

Reject remote verification, unknown flags and output paths inside the target. Default to a fresh private output directory outside the snapshot. Print its location. Support JSON on stdout with diagnostics on stderr. Use the ordered exit rules below. Include the mode in every summary.

## Analysis contract

1. Resolve a bounded file set, sort relative paths and hash length-delimited paths, normalized modes and bytes. Record source SHA when available, digest, omissions and working directory. A commit SHA identifies origin while the digest binds the exact analysed input.
2. Parse Markdown blocks and adjacent prose into runtime, directory, ordered commands and a GET contract. Support the fixture forms of `npm ci`, `npm start` and `npm run NAME`. Preserve line ranges. Multiple plausible paths, complex shell syntax or ambiguous expected responses require review.
3. Apply the [npm launch rules](security-model.md#launch-resolution), including the server.js fallback. Compare package scripts and lock metadata, including shrinkwrap, with documented steps. Walk literal import and require expressions from reachable entry points using a JavaScript parser. Normalize scoped names and subpaths, exclude Node built-ins, aliases, self-references and relative files. Check all dependency groups. Flag uncertain dynamic or optional paths for review.
4. Compare README, engines, packageManager, version files and platform constraints with the selected target using semver ranges. Record required variable names and port defaults. Missing target data yields unknown. A documented major selects a range. Check the actual image version again before execution.
5. Continue analysis after an earlier discrepancy. Infer a health contradiction only when a literal route, constant status and returned JSON can be traced unambiguously. Preserve supporting locations. General application semantics require a probe.

## Report contract

Version 1 uses a JSON Schema with required fields below. Reject unsupported major versions. Validate before atomic publication, with partial attempts retained on interruption.

| Section | Required content |
| --- | --- |
| `schemaVersion`, `mode`, `source` | Version, scan or verify, sanitized identity, SHA if known, digest, inspected paths and omissions |
| `target`, `contract` | Node/npm, OS, architecture, image digest when applicable, policy, command names, GET path, port and expected status/JSON |
| `findings[]` | Stable rule ID, phase, severity, confidence, path and lines or checked absence, observation, inference and action |
| `candidate`, `runs[]` | Nullable reviewed diff reference and digest, unique run IDs, variant, expected and observed environment digests, planned execution digest, approval references, timestamps, phase outcomes, exit codes, limits, probe comparison, lifecycle coverage through shutdown and cleanup |
| `verdict`, `reason` | Scan coverage or verification outcome and machine-readable reason. Empty runs for static scans. |

HTML and terminal summaries derive from the same JSON. The offline page filters by phase and severity, expands source references, compares baseline with both attempts and exposes skipped steps. Use keyboard-operable controls, text labels alongside color, and a readable summary with scripting disabled. Keep raw logs and absolute local paths out of reports.

See the [verification sequence](validation-workflow.md), [trade-offs](technical-decisions.md) and [delivery gates](implementation-plan.md).

## Reproducible execution

After local scan, `cleanclone verify ./service --plan` reads the versioned expected worker profile and local snapshot to prepare the proposed manifest for review. CI uses the same profile from protected policy. Only preflight establishes actual enforcement. Never grant execution from a source hash alone. Serialize each manifest using RFC 8785 canonical JSON and hash the UTF-8 bytes with SHA-256. Preserve argument order, sort unordered lists and represent unset variables explicitly. Keep timestamps, ephemeral IDs and measurements outside the hash.

- **Expected environment digest** binds the approved platform image digest, OS, architecture, kernel, Node/npm and Podman/OCI runtime versions, runner, lifecycle control and probe builds, effective UID, mounts, cgroups, network and security settings, limits, policy version, clean environment, npm settings and integrity hashes of offline inputs (empty for MVP).
- **Execution digest** binds the expected environment digest, snapshot digest including normalized file modes, operation, working directory, exact argument vectors and resolved script text, frozen original HTTP contract, probe timing and candidate diff hash where applicable. Record the launch resolution as explicit, implicit server.js or missing. The missing marker permits only approved failure reproduction.

Use the same operation name for both repeats of one variant. A grant names the planned execution digest. Before each operation, validate the original grant against the plan. Start only a trusted helper in the empty sandbox. Measure the same profile fields, normalize them with the same schema and compute an independent observed environment digest. Use exact version strings, numeric byte counts, normalized CPU ratios, sorted mount destinations with flags and capacities, and effective controller limits. Exclude worker names, container IDs, host-specific paths and timestamps. Record observations and mismatches separately from the approved plan. Only an exact match permits project transfer and launch.

### Drift decisions

Apply these rules in order before transferring project bytes. Every mismatch stops the operation. Retain earlier attempts and require a fresh evaluation after correction.

1. Unsafe or unobservable controls, an unapproved image or an unenforceable limit yield blocked `unsafe_profile` (exit 2) at any point.
2. A missing, expired or invalid grant for the original planned operation, or a changed snapshot, command or diff, yields blocked `approval_invalid` (exit 2). Keep the original plan fixed while inspecting the worker.
3. An otherwise safe observed profile differing from the expected profile before the first baseline yields blocked `profile_mismatch` (exit 2). After a matching baseline or first pass, safe worker drift yields inconclusive `environment_drift` (exit 2). The original grant remains valid solely for the original plan. Never derive a replacement grant from observations.
4. Keep the same approved profile across baseline, generation and candidate. Only reviewed input and operation differences are allowed. Both verification passes require one identical execution digest.

## Lifecycle verdicts

Apply the [lifecycle rule](security-model.md#lifecycle-equivalence) before crediting any successful attempt. A statically unsupported launch yields `lifecycle_unsupported`. A missing required control at preflight yields `unsafe_profile`. Runtime delegation, including a denied attempt, yields `runtime_delegation`. A gap or loss of coverage after launch yields `lifecycle_unproven`. Each is blocked with exit 2 and disqualifies the entire evaluation, including any prior passing attempt. Keep all applicable reasons. Use `listener_unattributed` as the primary reason for an observed competing listener and retain any delegation violation as supporting evidence.

## Exit precedence

Use the first matching row across CLI, JSON and HTML. Retain every phase outcome, coverage gap and finding even when a higher-priority reason wins.

| Exit | Condition |
| --- | --- |
| 3 | Invalid invocation, internal error or inability to publish a valid report |
| 2 | Blocked by policy, safety, infrastructure or cleanup, including missing approvals |
| 2 | Incomplete scan coverage, ambiguous evidence, mixed attempts, safe mid-evaluation drift or insufficient verification evidence |
| 1 | Complete scan with at least one confirmed blocker, or conclusive failed verification |
| 0 | Complete scan with warnings at most, successful report rendering or verified execution |

Report `coverage`, `highestSeverity`, `verdict`, `reason` and `exitCode` independently. A report command returns its rendering status and displays the original operation’s stored exit code. See [review resolutions](review-resolution.md).
