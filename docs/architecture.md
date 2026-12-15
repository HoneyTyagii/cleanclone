# CleanClone MVP architecture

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
| `cleanclone verify ./service --trust DIGEST` | Require the reviewed local digest and display the exact actions. Replay the supported baseline. Block missing-lock repair by default. Require explicit approval before generating a lock and separate approval before verifying the resulting diff. |
| `cleanclone report ./reports/report.json` | Validate the schema and render a local HTML file without reading the project again. |

Reject remote verification, unknown flags and output paths inside the target. Default to a fresh private output directory outside the snapshot. Print its location. Support JSON on stdout with diagnostics on stderr. Exit 0 for complete scans without blockers or successful verification, 1 for confirmed findings or failed verification, 2 for blocked or inconclusive operations and 3 for usage or internal errors. Include the mode in every summary.

## Analysis contract

1. Resolve a bounded file set, sort relative paths and hash length-delimited paths and bytes. Record source SHA when available, digest, omissions and working directory. A commit SHA identifies origin while the digest binds the exact analysed input.
2. Parse Markdown blocks and adjacent prose into runtime, directory, ordered commands and a GET contract. Support the fixture forms of `npm ci`, `npm start` and `npm run NAME`. Preserve line ranges. Multiple plausible paths, complex shell syntax or ambiguous expected responses require review.
3. Compare package scripts and lock metadata, including shrinkwrap, with documented steps. Walk literal import and require expressions from reachable entry points using a JavaScript parser. Normalize scoped names and subpaths, exclude Node built-ins, aliases, self-references and relative files. Check all dependency groups. Flag uncertain dynamic or optional paths for review.
4. Compare README, engines, packageManager, version files and platform constraints with the selected target using semver ranges. Record required variable names and port defaults. Missing target data yields unknown. A documented major selects a range. Check the actual image version again before execution.
5. Continue analysis after an earlier discrepancy. Infer a health contradiction only when a literal route, constant status and returned JSON can be traced unambiguously. Preserve supporting locations. General application semantics require a probe.

## Report contract

Version 1 uses a JSON Schema with required fields below. Reject unsupported major versions. Validate before atomic publication, with partial attempts retained on interruption.

| Section | Required content |
| --- | --- |
| `schemaVersion`, `mode`, `source` | Version, scan or verify, sanitized identity, SHA if known, digest, inspected paths and omissions |
| `target`, `contract` | Node/npm, OS, architecture, image digest when applicable, policy, command names, GET path, port and expected status/JSON |
| `findings[]` | Stable rule ID, phase, severity, confidence, path and lines or checked absence, observation, inference and action |
| `candidate`, `runs[]` | Nullable reviewed diff reference and digest, unique run IDs, variant, timestamps, phase outcomes, exit codes, limits, probe comparison and cleanup |
| `verdict`, `reason` | Scan coverage or verification outcome and machine-readable reason. Empty runs for static scans. |

HTML and terminal summaries derive from the same JSON. The offline page filters by phase and severity, expands source references, compares baseline with both attempts and exposes skipped steps. Use keyboard-operable controls, text labels alongside color, and a readable summary with scripting disabled. Keep raw logs and absolute local paths out of reports.

See the [verification sequence](validation-workflow.md), [trade-offs](technical-decisions.md) and [delivery gates](implementation-plan.md).
