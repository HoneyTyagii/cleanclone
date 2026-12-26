# Security model

> The [M1 amendment](m1-amendment.md) covers the synthetic control. The [M3 amendment](m3-verification.md) allows normal npm lifecycle execution for a second closed local template with operation-specific approvals. General project execution remains blocked.

Protect the contributor’s files, credentials, network, compute budget and report integrity. Treat repository text, archives, scripts, dependencies and process output as untrusted. Rootless containers share the host kernel. The MVP restricts execution to reviewed local projects on Linux. Public GitHub URLs always receive static analysis.

## Current trust boundaries

| Input | Allowed operation | What requires review |
| --- | --- | --- |
| Local directory or public GitHub revision | Bounded [static analysis](m2-analysis.md#input-and-output) | Review incomplete coverage and sensitive names before sharing a report. |
| Trusted local template | [Approved replay](m3-verification.md#local-workflow) on a dedicated worker | Inspect the source, worker, original GET and exact command or patch for each grant. Stop on drift or uncertain cleanup. |
| Imported JSON | [Offline inspection](m4-dashboard.md#report-boundary) | Verify provenance independently. The viewer cannot grant execution. |
| Pull request or main push | [Hosted checks](m5-testing-automation.md#execution-boundaries) and inventory | Trusted evaluation requires a [separate protected worker and policy](release-readiness.md#independent-release-qualification). |

The remaining sections describe the original design requirements. The M1 and M3 amendments above govern current execution eligibility and lifecycle handling.

## Intake and trust

- Accept HTTPS GitHub owner/repository identifiers only. Reject credentials, arbitrary ports, query strings and alternative hosts. Resolve refs through the public API without ambient tokens. Fetch the SHA archive and allow only validated HTTPS redirects to GitHub’s archive host. Bound redirects to two and acquisition to 30 seconds. Report rate limits and incomplete downloads.
- Limit compressed input to 20 MiB, expanded content to 100 MiB, individual files to 5 MiB and entries to 5,000. Enforce actual streamed counts. Reject absolute paths, traversal, links, devices, duplicate normalized names and ambiguous archive roots. Never initialize submodules or execute Git hooks.
- Apply the same containment to local reads. Exclude VCS metadata, dependency trees, credential files, environment files and reports. Refuse symlink traversal and detect changes during collection. Keep snapshot bytes immutable. Report missing coverage and block execution if exclusions alter required inputs.
- Parse data with bounded, maintained parsers in a limited worker. Never load repository plugins, configuration code or executable Markdown. A local operator reviews the exact digest, launch target, dependencies and permitted commands. Trust expires on any change. Lock generation is blocked by default and requires separate explicit approval for the input digest. Trust and CI digest approval alone grant no generation permission. Bind every grant to the [execution manifest](architecture.md#reproducible-execution). Candidate approval covers only the displayed diff and resulting digest. CI follows the [fixture approval procedure](implementation-plan.md#ci-approval-procedure).

## Execution controls

Preflight a local rootless Podman engine, user namespaces, delegated cgroup v2 controllers and an approved local Node.js 24 image pinned by digest. Confirm effective limits with a disposable preflight check. Classify unavailable controls and version differences using the [drift decisions](architecture.md#drift-decisions). Reject remote engines and automatic image pulls.

| Exposure | Required policy |
| --- | --- |
| Host access | Run as a nonzero container UID, drop all capabilities, enforce no-new-privileges, default seccomp and host security labeling where available. Keep root filesystem read-only. No privileged mode, host bind mounts, engine socket, devices or shared namespaces. |
| Data transfer | Stream approved files to an image-owned helper into private writable tmpfs. Use fixed argument arrays. Pass only explicit runtime variables, clean HOME and PATH. Disable proxy inheritance. Exclude cloud, Git, SSH and npm credentials. |
| Network | Use `--network=none` with loopback only. No published ports. Probe a validated literal loopback URL internally. Reject remote URLs, redirects and arbitrary probe headers. |
| Supply chain | Accept only reviewed npm commands, disable implicit install and launch hooks, skip audits and funding requests, and use offline mode. Apply the eligibility gates below before suppressing any hook. Report unsupported cases. |
| Resource exhaustion | One concurrent attempt, 1 CPU, 512 MiB memory, no additional swap, 128 PIDs. Limit workspace to 192 MiB and temporary files to 32 MiB within memory. Bound install to 60 seconds, readiness to 15 seconds and each container to 90 seconds. Cap captured output at 256 KiB per stream and terminate on overflow. |

### Launch resolution

For the pinned npm version, resolve `npm start` to an explicit start script first. If absent, accept the [npm default](https://docs.npmjs.com/cli/v11/commands/npm-start/) of `node server.js` only for a regular root server.js in the selected package. Without either target, record a missing launch target. For `npm run dev` require the named script. Preserve the original npm invocation for baseline reproduction, including a reviewed missing-script failure. Block other uncertain resolution paths.

Support a single foreground `node FILE` command using a literal package-relative regular file and the pinned Node binary. Reject nested npm calls, wrappers, shell composition, substitutions and backgrounding before target execution, even if no outer hook is declared. Apply lifecycle checks to explicit and implicit starts. For the supported service, require a single identifiable Node server and block additional application processes or runtime npm delegation. Allow only the known npm launcher and its standard shell intermediary alongside the service. Enforce the following rule throughout every baseline and candidate attempt, including implicit starts.

### Lifecycle equivalence

Before starting the launch command, arm a trusted control that prevents or reliably records every attempted process delegation and executable replacement in the launch tree. Permit only the reviewed npm launcher, its optional standard shell and the single approved Node entry point in that order. Cover descendants, short-lived children, detached work and shutdown handlers until the tree is empty and final evidence has been collected. A Node service that invokes npm can pass inherited script suppression to the child and bypass a failing hook before the first probe.

Require evidence of attempted delegation even when the control denies it and the service handles the denial. Periodic process snapshots and HTTP responses alone cannot establish equivalence. If the control is unavailable before launch, block before running project commands. If delegation occurs or evidence is incomplete, stop the attempt, clean up and return **Blocked** (exit 2). Preserve a sanitized phase and reason. Never retry a policy violation as a repair or count a partial observation as a pass. Keep the existing isolation limits in force.

### Execution eligibility

Inspect the selected npm version’s install and launch lifecycle before running any project command. Block if suppression would skip a declared install, prepare, pre/post-install, pre/post-prepare, prepublish or dependencies hook or pre/post hook for the chosen script. Include implicit native builds, such as binding.gyp, and block uncertain equivalence. Check the candidate again after changing the command. A failing prestart must never be bypassed to earn a pass.

Only standalone packages with empty production, development, peer, optional and bundled dependency sets qualify. Check both bundle aliases, transitive lock entries and overrides. Block workspaces, links, local paths, Git or registry packages, project npm configuration and custom registries. External dependency support requires a future integrity-checked offline supply policy. A cache miss is blocked infrastructure. A literal undeclared import is a source finding, eligible for baseline reproduction without fetching anything.

Recognize npm-shrinkwrap.json precedence and report competing locks as ambiguous. Accept one parseable v3 lock with consistent root metadata and no external entries. Report malformed, inconsistent or unsupported locks separately and block candidate generation. Only a genuinely absent pair qualifies for the missing-lock approval path. Allow the trusted missing-lock baseline to reproduce the install error.

### Storage and supervision

Disable implicit writable tmpfs and image volumes with `--read-only-tmpfs=false` and `--image-volume=ignore` alongside read-only root. Explicitly allocate 192 MiB workspace and 32 MiB temporary storage including HOME and npm cache. Require read-only shared memory and runtime paths. Inventory effective mounts including /dev/shm, /run and /var/tmp. Reject unexpected writable storage, anonymous volumes or unbounded log sinks. Disable persistent engine logs and bound streamed diagnostics. Verify exact options on the target engine during M1.

Enforce an engine-side 90-second lifetime independent of the CLI watchdog. Use the same limits for generation and follow the journal protocol below. On supervisor loss, the engine deadline bounds runtime and restart reconciliation removes residual resources. Block if either deadline cannot be enforced.

Never fetch a package based solely on an import. Explicit npm launches still run project code under script suppression. Review every named script.

## Failure handling and reporting

### Serialized recovery

Acquire one exclusive, non-inherited OS file lock per local user and engine before recovery or creation. Hold it through final cleanup and journal retirement. A second CLI returns blocked `runner_busy` without touching resources. The supervisor owns the lock and the OS releases it on death.

1. Before create, atomically persist and sync a private intent with random ownership label, unique container name, engine identity and operation digest. Sync the containing directory after each journal replacement.
2. Create stopped. Record and sync the full ID before start. Record running state after start. Use the stored ID even if that last update is interrupted.
3. On restart under the lock, reconcile incomplete intents first. With no ID, require one exact name, label and engine match before adopting and persisting its ID. Retire a zero-match intent only after confirming creation has settled and no owned resources remain. Block ambiguous ownership, in-flight creation or engine errors. With an ID, cross-check all identifiers before removal.
4. On exit, cancellation or recovery, stop owned processes, allow five seconds, then force-remove only confirmed owned containers. Delete owned temporary files and confirm absence before retiring the journal. On failure retain the journal, suppress verified status and block launches until reconciliation succeeds. Never prune unrelated resources.

Emit allowlisted diagnostic fields. Strip terminal controls, secrets, absolute paths and URL credentials before persistence. Keep reports owner-readable by default. Render untrusted strings as text, escape embedded JSON, use a restrictive content security policy with hashed local scripts, disable network requests and omit raw HTML, logs and clickable repository-supplied URLs.

## Required abuse tests

Use controlled synthetic cases for path escapes, excessive expansion, command injection, HTML injection, fake secrets, blocked outbound connections, resource exhaustion and cancellation. Verify zero writes to host sentinels, no leaked canary values, no surviving owned resources and an explicit blocked outcome on failed preflight. A malicious local project or compromised kernel remains outside the trust guarantee.
