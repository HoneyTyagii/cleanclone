# Security model

Protect the contributor’s files, credentials, network, compute budget and report integrity. Treat repository text, archives, scripts, dependencies and process output as untrusted. Rootless containers share the host kernel. The MVP restricts execution to reviewed local projects on Linux. Public GitHub URLs always receive static analysis.

## Intake and trust

- Accept HTTPS GitHub owner/repository identifiers only. Reject credentials, arbitrary ports, query strings and alternative hosts. Resolve refs through the public API without ambient tokens. Fetch the SHA archive and allow only validated HTTPS redirects to GitHub’s archive host. Bound redirects to two and acquisition to 30 seconds. Report rate limits and incomplete downloads.
- Limit compressed input to 20 MiB, expanded content to 100 MiB, individual files to 5 MiB and entries to 5,000. Enforce actual streamed counts. Reject absolute paths, traversal, links, devices, duplicate normalized names and ambiguous archive roots. Never initialize submodules or execute Git hooks.
- Apply the same containment to local reads. Exclude VCS metadata, dependency trees, credential files, environment files and reports. Refuse symlink traversal and detect changes during collection. Keep snapshot bytes immutable. Report missing coverage and block execution if exclusions alter required inputs.
- Parse data with bounded, maintained parsers in a limited worker. Never load repository plugins, configuration code or executable Markdown. A local operator reviews the exact digest, launch target, dependencies and permitted commands. Trust expires on any change. Lock generation is blocked by default and requires separate explicit approval for the input digest. Trust and CI digest approval alone grant no generation permission. Candidate approval covers only the displayed diff and resulting digest. CI may use a reviewed digest allowlist for fixed fixtures.

## Execution controls

Preflight a local rootless Podman engine, user namespaces, delegated cgroup v2 controllers and an approved local Node.js 24 image pinned by digest. Confirm effective limits with a disposable preflight check. Block on unavailable controls or unexpected versions. Reject remote engines and automatic image pulls.

| Exposure | Required policy |
| --- | --- |
| Host access | Run as a nonzero container UID, drop all capabilities, enforce no-new-privileges, default seccomp and host security labeling where available. Keep root filesystem read-only. No privileged mode, host bind mounts, engine socket, devices or shared namespaces. |
| Data transfer | Stream approved files to an image-owned helper into private writable tmpfs. Use fixed argument arrays. Pass only explicit runtime variables, clean HOME and PATH. Disable proxy inheritance. Exclude cloud, Git, SSH and npm credentials. |
| Network | Use `--network=none` with loopback only. No published ports. Probe a validated literal loopback URL internally. Reject remote URLs, redirects and arbitrary probe headers. |
| Supply chain | Accept only reviewed npm commands, disable implicit install and launch hooks, skip audits and funding requests, and use offline mode. Reject project npm configuration overrides, file or Git dependencies and required lifecycle hooks for execution. Report unsupported cases. |
| Resource exhaustion | One concurrent attempt, 1 CPU, 512 MiB memory, no additional swap, 128 PIDs. Limit workspace to 192 MiB and temporary files to 32 MiB within memory. Bound install to 60 seconds, readiness to 15 seconds and each container to 90 seconds. Cap captured output at 256 KiB per stream and terminate on overflow. |

The initial image supports dependency-free services. External packages require a reviewed, integrity-checked offline input set. Until available, report blocked. Never fetch a package based solely on an import. Explicit npm launches still run project code under script suppression. Review every named script.

## Failure handling and reporting

Assign an unpredictable run ID and ownership label. Record the container ID before work. On success, error, timeout or signal, stop the process tree, force-remove only the owned container after a five-second grace period, delete private temporary files and verify removal. Persist a private recovery journal for interrupted cleanup. On restart, verify ownership and IDs before reclaiming abandoned resources. Never prune unrelated resources. A cleanup failure blocks further runs and suppresses verified status.

Emit allowlisted diagnostic fields. Strip terminal controls, secrets, absolute paths and URL credentials before persistence. Keep reports owner-readable by default. Render untrusted strings as text, escape embedded JSON, use a restrictive content security policy with hashed local scripts, disable network requests and omit raw HTML, logs and clickable repository-supplied URLs.

## Required abuse tests

Use controlled synthetic cases for path escapes, excessive expansion, command injection, HTML injection, fake secrets, blocked outbound connections, resource exhaustion and cancellation. Verify zero writes to host sentinels, no leaked canary values, no surviving owned resources and an explicit blocked outcome on failed preflight. A malicious local project or compromised kernel remains outside the trust guarantee.
