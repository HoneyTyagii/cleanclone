# Technical decisions

Proposed for the 7 January 2027 MVP. Each choice prioritizes reproducible evidence, a small operational footprint and the five [fixture outcomes](validation-workflow.md).

| Decision | Alternatives considered | Rationale and cost |
| --- | --- | --- |
| Node.js 24 LTS, npm, JavaScript ES modules and `node:test` | TypeScript build or a second implementation language | One toolchain covers the CLI, fixtures and probe. Use JSDoc and runtime schema validation at boundaries. Reconsider compilation if module contracts become hard to maintain. |
| Modular CLI with local files | Hosted service or persistent job queue | Removes multi-tenant isolation and server operations from the deadline. Runs serialize on one machine. |
| GitHub API snapshot pinned to SHA | Full Git clone or remote execution | Limits network and checkout behavior, preserves reproducibility and avoids Git credentials. Archives omit history and may omit submodule contents. Surface those gaps. |
| Markdown and JavaScript parsers with explicit rules | Regex-only matching or model-generated shell steps | Syntax and source positions reduce false positives. Restrict automation to literal, supported patterns. Ambiguity requires review. |
| Rootless Podman on Linux | Host subprocesses, Docker daemon or disposable VMs | Podman supports resource controls and local daemonless execution. Host execution lacks containment. VMs provide stronger kernel isolation at higher setup cost. Revisit VMs before accepting untrusted workloads. |
| Network-disabled, offline npm replay | Open registry access or a managed dependency proxy | Prevents egress and registry drift. Dependency-heavy projects may receive static results only. A controlled mirror needs separate provenance and availability tests. |
| One minimal candidate with two fresh attempts | One warm rerun or an autonomous repair loop | Identical candidate bytes and isolated caches reveal state leakage. Runtime cost increases. Mixed results remain inconclusive. |
| Schema-first JSON and self-contained HTML | Terminal-only output or hosted dashboard | One evidence model supports CI and local comparison. Safe rendering requires explicit escaping and browser tests. |

## Missing lockfile policy

Report the missing lock as an install blocker. Keep generation disabled until explicitly approved for that snapshot. Baseline failure may still be recorded. Require separate approval of the generated diff before replay to preserve the original install contract and prevent implicit dependency changes.

## Evidence and unresolved assumptions

Node lists [v24 as LTS](https://nodejs.org/en/about/previous-releases). The [npm clean-install contract](https://docs.npmjs.com/cli/v11/commands/npm-ci/) requires a lock and describes which explicit scripts still run. The [GitHub archive API](https://docs.github.com/en/rest/repos/contents#download-a-repository-archive-tar) redirects downloads. The [Podman run reference](https://docs.podman.io/en/latest/markdown/podman-run.1.html) documents rootless and cgroup constraints. Sources consulted 15 December 2026.

Local version checks reported Node.js 24.22.3, npm 11.19.1, Podman 6.2.1 and a cgroup v2 filesystem. These observations establish tool availability only. The first build milestone must establish effective controller delegation, loopback probing and cleanup on a supported Linux host. Record and pin the tested image digest and npm patch version then. Avoid assuming the same support on hosted CI runners.

The fixtures exercise no installed third-party dependencies. Static analysis covers external declarations, while the first guaranteed execution profile covers dependency-free services. Measure blocked cases separately before expanding the supported profile.
