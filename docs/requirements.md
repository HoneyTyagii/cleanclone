# CleanClone requirements

These are proposed product requirements derived from [five static examples](problem-statement.md). No execution capability has been implemented or approved for Stage 1.

## Users and stories

- **First-time contributor** — I want the exact failing step, supporting file references and a safe next action so I can distinguish a local mismatch from a repository defect.
- **Maintainer** — I want a minimal proposed diff and comparable before/after evidence so I can review a fix without changing the published success condition.
- **Reviewer or CI operator** — I want machine-readable outcomes and explicit reasons for blocked checks so an untested change cannot appear verified.

## Functional requirements

| ID | Required behavior |
| --- | --- |
| F1 | Accept a local snapshot or public GitHub repository. Record the resolved revision or content digest, project directory and files examined. Preserve the original. |
| F2 | Default to static inspection. Extract prerequisites, ordered commands, working directory and expected outcome from documentation. Flag ambiguous alternatives. Never treat prose as execution authority. |
| F3 | Compare install commands with lockfiles, script names with manifests and direct imports with dependencies. Exclude built-ins and local paths. Identify independent discrepancies beyond the first blocker. |
| F4 | Compare documented runtime, package manager, platform, port and environment requirements with explicit configuration and available target metadata. Distinguish conflicts from unknowns. Never collect secret values. |
| F5 | Report phase, severity, location, evidence, inference, confidence and next action in readable text and structured output. Separate static predictions from observations. |
| F6 | Offer a minimal reviewable change when justified. Require human review for ambiguous package identities, application behavior or conflicting intent. Never silently change tests, health expectations or the source checkout. |
| F7 | Only after authorization and isolation checks, compare baseline and candidate in separate disposable copies with matched inputs. Record commands, versions, exit status, timeouts and redacted probe results. Mark downstream checks skipped when blocked. |
| F8 | Distinguish verified, failed, blocked and inconclusive outcomes. Require the original end condition to pass before claiming a repair. Retain sanitized evidence and remove temporary resources. |

## Security boundaries for future execution

Treat files, documentation, dependency hooks, build scripts and tool output as untrusted.

| Risk | Required safeguard |
| --- | --- |
| Archive traversal, symlinks or expansion bombs | Bound file count and size, reject escaping paths and unsafe links, and contain reads within the snapshot. |
| Prompt injection or arbitrary shell commands | Keep repository text separate from policy. Review explicit commands and arguments. Never execute copied prose automatically. |
| Host compromise or persistence | Require a disposable sandbox suitable for untrusted code, non-root execution, no privileged mode, host mounts, daemon socket or shared writable caches. Fail closed if unavailable. |
| Credential theft or network abuse | Strip inherited credentials and agents. Block outbound traffic by default, including metadata and private networks. Restrict approved dependency retrieval to trusted sources. Probe only inside the sandbox. |
| Dependency confusion or malicious hooks | Check provenance and integrity. Disable lifecycle hooks by default and disclose when this limits fidelity. Never install a guessed package. |
| Resource exhaustion or log leakage | Bound CPU, memory, processes, disk, output and elapsed time. Redact secrets, sanitize terminal controls and destroy resources on cancellation or timeout. |

## Scope and limitations

Initial evidence supports single-package Node.js/npm HTTP services. Other ecosystems, private registries, monorepos, native builds and external services need separate validation. Dynamic imports and generated configuration may defeat static analysis. An unavailable dependency source is an environmental blocker. A passing probe covers only the tested revision, environment and behavior. Isolation reduces risk but cannot guarantee safety.
