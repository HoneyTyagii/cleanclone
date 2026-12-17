# M1 isolation feasibility

**17 December 2026 · Closed synthetic control only. General project execution remains blocked.**

The [M1 amendment](m1-amendment.md) selects a closed package running normal npm semantics. The [two commands](../README.md#closed-lifecycle-control) separate review from execution. A successful control reports `feasible`, never Verified. The original diagnostic deliberately retains `lifecycle_unproven` (exit 2).

In the original diagnostic a successful HTTP response was possible after inherited npm suppression skipped a failing hook. The tested tracer missed the delegation. All launches below used fixed synthetic workloads. The two diagnostic attempts collect measurements and never count as candidate passes.

## Reproduction

Follow the [local commands](../README.md#synthetic-isolation-checks) on a dedicated Linux worker. This worker used local rootless Podman 6.2.1, crun 1.31, systemd cgroup v2, seccomp and SELinux. The scratch image included system Node v24.22.3, npm 11.19.1, a shell and their libraries. Its manifest digest was `sha256:4f14a6ef5e249fa0310c621d6068843e13b3e400b11b6dd65fc434f35382f761`. Rebuilding can change that digest. No fixture or external repository was executed.

## Acceptance matrix

Numbers follow the [approved M1 criteria](implementation-plan.md#m1-isolation-acceptance). The previous checkpoint had eight unit and twenty integration tests. A passing regression can establish that a control fails closed.

| Gate | Earlier evidence | Current evidence and boundary |
| --- | --- | --- |
| 1. Identity | In-container UID and security flags | UID 1000, remapped user namespace, empty effective, permitted, bounding and ambient capability sets, no-new-privileges and filter mode. Compare local image ID, exact command, workdir and inspect settings before start. The closed trial also requires enforcing SELinux and a container_t process label. |
| 2. Controllers | Leaf limits and pressure | Host hierarchy inspection during the detached timer found no stricter ancestor. CPU 100000/100000, memory 536870912 bytes, swap 0, PIDs 128. Bounded workloads increased throttling, OOM-kill and PID-denial counters. The closed helper waits for the host hierarchy check before writing any package bytes. |
| 3. Storage | Private mounts filled | Read-only root, no unexpected writable mount in the probe list, no volume, 192 MiB work and 32 MiB temp tmpfs with noexec, nosuid and nodev. Both rejected one extra byte with ENOSPC. A host marker was invisible and unchanged. The credential canary was absent from the probe environment and JSON. |
| 4. Network and HTTP | Reserved IP and direct child | See the endpoint and attribution trials below. The normal npm chain and substituted listener are covered. A fixed endpoint and stable inode now bind the closed service. Arbitrary handoff remains outside the supported profile. |
| 5. Recovery | Cancellation, restart and timer | All three named pre-start windows, repeated cleanup denial, active lock contention, SIGTERM, SIGKILL and separate 262145-byte stdout and stderr floods exercised. A live create paused before registration blocked recovery until the container appeared. |
| 6. Fail closed | Host unit checks | Injected missing controller, extra mount, disabled engine timer, changed argv and stale digest stop before start. Persistent removal failure blocks retries. No target command exists. Static scanning is outside M1. |
| 7. Lifecycle | Failing hook bypass reproduced | The original tracer still misses synchronous children and caught denial. The new exact-byte control excludes them before npm and runs without script suppression. |

## Lifecycle experiment and alternatives

The generated package defines `start` as a direct Node entry point. Its nested `npm run serve` has a failing `preserve`. Normal startup exited 7. With inherited suppression the nested command exited 0. In the separate HTTP service, the same nested command completed before listening, while serving and inside SIGTERM handling. All three exited 0.

The [Node diagnostics channel](https://nodejs.org/docs/latest-v24.x/api/diagnostics_channel.html) recorded one asynchronous spawn control and zero events for the three synchronous children. A separate Node permission test caught ERR_ACCESS_DENIED from execFileSync with zero events. Cooperative files establish the stimuli only. Polling misses reaped processes and cannot observe an attempt denied before process creation. An in-process subscription also depends on cooperation.

A trusted supervisor could investigate [kernel syscall mediation](https://docs.kernel.org/userspace-api/seccomp_filter.html) together with runtime-level denial evidence. A syscall observer alone cannot see rejection before a syscall. Any alternative must retain rootless privileges and existing filters, cover descendants and executable replacement through tree exit, and detect evidence loss. No such control was demonstrated.

The [S1 matrix](review-resolution.md#s1-runtime-acceptance) remains open for arbitrary JavaScript. The diagnostic never emits Verified. It cannot reliably distinguish runtime delegation from missing coverage. Outer-script rejection, a granted baseline, exact preflight and mid-run coverage-loss reasons, detached work, second-candidate invalidation and two fully monitored clean passes remain unproven. Reports for real projects are outside this experiment.

## Listener and network trials

The helper checks npm, the optional shell and the exact Node entry point using procfs, start times, executable paths and parentage. On fresh IPv4 connections it matches the sole listener and accepted socket inode to the service before sending GET, then checks the listener and process chain again. Three HTTP 200 responses with the expected body must span at least one second. The npm PID failed the ownership check. A live responder on another port returned identical healthy JSON under its own identity and was rejected under the service identity. This tests endpoint substitution. It does not simulate simultaneous same-port sharing, namespace changes, unreadable procfs or early exit precedence. A faulted ownership result blocks further attempts.

The prior checkpoint’s pair of three-sample windows each spanned 1,108 ms. Both controlled TCP endpoints accepted host connections before and after the container test. Each received only those two connections. Container loopback returned ECONNREFUSED and the host private IPv4 address returned ENETUNREACH. Only loopback was visible inside. Inspect showed no published ports. A temporary host Unix socket returned ENOENT inside the container.

## Recovery and deadlines

The exclusive lock spans reconciliation and both probes. A synced intent precedes a separate creating record. The test preload kills the supervisor after intent sync, after create returns before ID persistence, and after ID sync before start. Restart without an image reconciled each case without launching a new workload. Recovery matches the engine, UUID name, label and recorded full ID when available. Missing matches during an unresolved create retain the journal and block. A separate crash-before-ID trial preserved an unrelated container in created state through reconciliation and a complete diagnostic. New trials killed the CLI before renaming the staged intent and ID records, and after syncing running state. Recovery removed private staging files and reconciled the last committed record. A FIFO held a real Podman create open before registration. After supervisor loss, restart returned ownership_uncertain and retained the journal. Releasing the FIFO allowed stopped creation to finish and the next restart reclaimed the container. If no matching container ever appears, the journal deliberately remains blocked. Process interruption does not simulate power loss.

The test shim denied removal twice. The same container survived both failures, the retry started nothing, and recovery removed it when the fault cleared. Each stream overflow independently returned output_limit and confirmed cleanup. [Podman's engine timeout](https://docs.podman.io/en/latest/markdown/podman-run.1.html) protected a 120-second synthetic timer after its small launch supervisor was killed. The real CLI kill and restart test is separate. An earlier test incorrectly assumed exit 137. Check elapsed time, stopped state, nonzero wait result and absence of OOM instead. Earlier Podman trials rejected redundant DNS and unsupported tmpfs UID options. The final profile retains network none and bounded mounts.

## Profile and manifest

The [runner](../src/runner.js) hashes image metadata, worker facts, ordered flags, limits, expected observations, policy, runner, rules and the combined probe source. A separate implementation re-serializes the synthetic manifest with sorted JSON keys and SHA-256, rebuilding argv from disk. It compares repeated execution and observation hashes. A stale expected digest returns approval_invalid with zero runs.

[Profile checks](../src/profile.js) compare engine inspect data against independent constants and runtime data against a pinned subset. A safe first runtime mismatch must block with profile_mismatch. A changed npm observation on attempt two must return inconclusive environment_drift. These tests alter returned evidence without weakening actual containers. For the closed control the separate approval covers one complete local plan. The runner rechecks the worker and digest before each creation, compares active engine argv and image with the approved build, and reads effective resource limits in the host hierarchy and container. The helper checks exact environment, versions and writable storage before npm. Each attempt reports a normalized environment digest. A locally supplied approval is a capability for this synthetic test, without CI identity, expiry or independent worker provisioning. No cross-worker reproducibility or general RFC 8785 compliance is claimed.

## Closed control and negative cases

The [reviewed package](../src/closed.js) has an exact three-file digest. The helper recreates those bytes on private tmpfs and checks the complete directory before install, after install and after shutdown. The dependency-free lock permits normal offline npm ci. No npm lifecycle suppression is inherited by start. Only the literal HTTP entry point is eligible. Adding even inert bytes requires a different reviewed profile.

The first preflight blocked because Podman included HOSTNAME in its inspect environment. The allowlist now requires its exact fixed value. A one-byte release marker consumed temporary storage, so the 32 MiB fill check correctly failed. A zero-length exclusive marker preserves the full capacity test. Neither change relaxes a limit.

The helper tests the fixed address for availability and discovers the listener through procfs without a PID file from the service. It validates process identity, the allowed tree and the same listening inode across the entire sample sequence. It checks accepted socket ownership before sending each GET. Only a clean npm exit, empty tree and unchanged files after SIGTERM complete the attempt.

## 16 December test record

| Command | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| `npm test` | 10 | 0 | 0 |
| `CLEANCLONE_TEST_IMAGE="$probe_image" npm run test:integration` | 33 | 0 | 0 |

All 28 earlier tests and 15 additions passed. Integration took 181.08 seconds. The detached timer exited after 90.364 seconds, without OOM. The two approved attempts returned install and launch exit 0. Their response completion times in milliseconds from launch were [138, 654, 1170] and [138, 655, 1171]. Both retained the reviewed bytes and had no remaining service processes.

Test-only instrumentation changed the package before install and separately occupied port 3210 before launch. The first stopped before npm ci and the second before npm start. Neither earned a sample. Changing the inspected invocation stopped release. Altered sample timing, missing tree or snapshot evidence on repeat and a changed host profile each prevented success. The legacy diagnostic still reproduced exits 7 and 0 and missed synchronous and denied attempts.

A separate sorted-key SHA-256 calculation reproduced the closed plan from the reported fields and local source. An additional approved replay matched the reviewed environment digest in each attempt and passed Ajv 8 validation. All 19 fixture files matched Stage 1. Final inventory had no containers, volumes or pending records. The private lock and trusted image remain for reuse. SELinux stayed enforcing.

**Boundary.** M1 demonstrates feasibility for the literal control on this worker. It provides no safe authorization for a different service. General delegation detection, arbitrary socket handoff, CI grants and permanent zero-match recovery remain outside this result. A new template or broader eligibility policy requires separate review.

## Earlier test record

| Final command | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| `npm test` | 8 | 0 | 0 |
| `CLEANCLONE_TEST_IMAGE="$probe_image" npm run test:integration` | 20 | 0 | 0 |

The full integration run took 143.4 seconds. The detached timer exited after 90.651 seconds with wait result -1 and no OOM. Initial fault-injection tests failed before launch because the harness tried to overwrite a read-only promisify property. A test-only bound wrapper fixed the harness. Final runs included all affected cases.

Ajv 8 validated the missing-image and two-run blocked reports against the [doctor schema](../src/doctor.schema.json). Final inventory showed zero containers, zero volumes and no recovery journal or pending journal write. Only the reusable private lock and trusted local image were retained for future diagnostics. All 19 fixture paths and bytes matched Stage 1 commit `ede1241`. No project was verified.

## 17 December acceptance corrections

The review regressions ran against the previous implementation first. Ajv accepted a success report with two unisolated attempts. Podman accepted an alternate profile for planning. All four changed HTTP expectations and all four install/start stream floods incorrectly received success.

- **Security.** The worker reads the configured default profile, verifies a root-owned regular file without group or world write access and binds its SHA-256, enforcing SELinux, process label type, empty capabilities and no-new-privileges to approval. The runner requests the pinned profile explicitly and verifies the engine options, label, kernel filter mode and capability state. It repeats the worker check before releasing npm. A different profile path, changed bytes or unreadable policy blocks execution. The pinned digest is specific to this reviewed worker. The worker trusts the local engine and kernel to load that profile.
- **HTTP.** The approved loopback endpoint, request path, expected status and exact response body govern all three attributed requests. Invalid destinations are rejected before installation. Negative cases alter the approved expectations while preserving the server. An early test exposed a race between invalid-host rejection and the release marker. Validation now follows the handshake before workspace creation.
- **Output.** The helper counts raw bytes without retaining npm output. Installation and startup share independent stdout and stderr counters for one attempt. Either stream exceeding 262144 bytes terminates the child and the private PID namespace. A replay that flooded both streams after npm ci blocked. Two clean attempts with 160066 stdout and 160000 stderr bytes each succeeded. Writing 140000 stdout bytes in each phase triggered the cumulative limit. All three trials confirmed cleanup.
- **Report.** The CLI validates JSON using Ajv 8.20.0. Successful reports require two complete isolated runs with matching runtime settings, capped output, successful phases, listener ownership, shutdown and cleanup. Runtime checks enforce ordered timing, the approval digest, recomputed environment hash and matching observations. Mutating the second run invalidates the pair.

### Acceptance run before the recovery correction

| Command | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| `npm test` | 11 | 0 | 0 |
| `CLEANCLONE_TEST_IMAGE="$probe_image" npm run test:integration` | 44 | 0 | 0 |

The original 43 tests and 12 additions passed. The first full integration run had 42 passes and two unexpected unsafe_profile results in the original diagnostic. Three isolated repeats returned the expected outcome. To avoid enumerating process descriptors during deliberate child teardown, the diagnostic now waits for the serving stimulus to complete. The exact cause of the earlier intermittent failures was unconfirmed. The full rerun took 204.61 seconds for integration. Both closed readiness windows spanned 1035 ms. The detached timer stopped after 90.132 seconds.

Independent SHA-256 reconstruction matched the seccomp policy, environment and execution digests. Alternate configuration, changed profile bytes and unavailable policy evidence all blocked. The four HTTP mismatch cases and four npm overflow cases returned exit 2 with cleanup confirmed. All 19 fixtures matched ede1241. Rootless Podman and enforcing SELinux remained active. No containers, volumes or pending journals remained. The trusted image and private reusable lock were retained.

The four review findings pass for the closed M1 synthetic control on this worker. Broader project execution remains blocked under the amendment.

### Recovery after a security configuration change

A new regression killed the supervisor with SIGKILL after it synced the created container ID and before start. A restart used the same local engine and a byte-identical seccomp policy at an unapproved path. Before the fix, the CLI returned `unsafe_profile` and left the journaled container beside an unrelated stopped control.

The runner now checks local rootless identity and storage roots, validates the private state directory and takes the exclusive lock before reconciliation. It checks the journal's engine digest and container ownership before removal. Only then does it evaluate the execution profile. The same restart removed the owned container and cleared the journal, preserved the unrelated control and returned `unsafe_profile` with exit 2 and confirmed cleanup. A previously approved digest authorized no new run.

A separate test changed the reported engine run root. Recovery returned `ownership_uncertain` and retained the container and byte-identical journal until the original engine identity was restored. If Podman cannot identify the local engine, automatic recovery must wait.

**Final M1 acceptance on this worker.** All 11 unit and 46 Podman integration tests passed, including the previous 55 tests and both new regressions. No failures or skips occurred. The integration suite took 195.26 seconds. Both closed readiness windows spanned 1032 ms and the detached timer stopped after 90.056 seconds. Both recovery tests also passed again with a full container ID comparison for the unrelated control. All 19 fixtures matched `ede1241`. Rootless Podman and enforcing SELinux remained active. No containers, volumes or pending journals remained. The reusable lock and trusted image were retained.
