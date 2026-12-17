# Stage 2 review resolution

> [M1 amendment](m1-amendment.md) applies only to the closed synthetic lifecycle control. General project execution remains blocked.

Reviewed against 8869a39. All eight changes are design decisions. Implementation and runtime acceptance remain pending. The original [Stage 1 thresholds](success-criteria.md) still apply.

## Findings

| ID and original finding | Technical impact | Resolution and affected document | Future test | Remaining limitation |
| --- | --- | --- | --- | --- |
| F1 P1 Suppressed npm hooks | A broken prestart can disappear during replay. | [Block suppressed lifecycle paths](security-model.md#execution-eligibility) before launching. | R1 | Hook-dependent projects remain static-only. |
| F2 P1 Incomplete writable storage limits | Extra mounts can escape the intended disk budget. | [Disable implicit volumes and inspect effective mounts](security-model.md#storage-and-supervision). | M1.3 and R8 | Platform mount defaults require empirical checks. |
| F3 P1 Incomplete digest binding | Different environments can produce apparently repeatable passes. | [Hash the full environment and operation](architecture.md#reproducible-execution) and invalidate stale grants. | R6 and vary npm or command flags independently | External timing and kernel scheduling remain variable. |
| F4 P1 One healthy response | Short-lived services can pass. | [Require sustained readiness and live processes](validation-workflow.md#replay-and-probe). | R2, R3, R10 | The observation window covers startup only. |
| F5 P2 CI approval conflict | Blanket fixture trust can permit unintended repairs or stall automation. | [Separate baseline, generation and replay grants](implementation-plan.md#ci-approval-procedure). | R7 and reject a changed diff | Maintainers must refresh grants after changes. |
| F6 P2 Dependency eligibility unclear | Missing offline inputs can be blamed on source code. | [Classify dependency groups, locks and configuration](security-model.md#execution-eligibility). | R5 and test each excluded group separately | Third-party install paths remain outside MVP execution. |
| F7 P2 Overlapping exit codes | Partial scans can appear successful or hide findings. | [Use ordered status rules](architecture.md#exit-precedence) and retain phase reasons. | R4, R9 and partial scan with a blocker must return 2 and retain the blocker | Consumers need JSON for detailed reasons. |
| F8 P2 Orphaned container after CLI loss | A dead watchdog cannot terminate work. | [Enforce an engine deadline and journal recovery](security-model.md#storage-and-supervision). | [M1.5](implementation-plan.md#m1-isolation-acceptance) and R9 | Residual files may persist until reconciliation. |

## Regression requirements

Use disposable synthetic packages in verify mode. Unless stated otherwise, grant the exact baseline operation, use the approved matching worker, provide a dependency-free v3 lock and a direct foreground service, and require successful cleanup. Count project attempts from the first project command, excluding helper-only preflight. Each case below requires zero verified verdicts. Persist the listed reason, exit code, phase outcomes and attempts. Require CLI, JSON and HTML to agree.

For R4 and R10, reproduce one missing dev script baseline, approve the README-only change to `npm start` and run the same candidate twice. For R4 inject a readiness timeout on attempt two under the same profile. All other rows use the original input only.

| ID | Stimulus | Required result |
| --- | --- | --- |
| R1 | Failing prestart alongside an otherwise healthy service | Blocked 2, `lifecycle_unsupported`, zero attempts |
| R2 | One baseline, no supported repair. Attributed service returns one valid 200 then exits before the second sample | Failed 1, `service_exited`, one launch, exit recorded before stability |
| R3 | One baseline, no supported repair. Live attributed service returns 200 with `{"ok":false}` for the full 15 seconds | Failed 1, `body_mismatch`, at least one response and zero matching bodies |
| R4 | First candidate passes and second times out | Inconclusive 2, `mixed_attempts`, retain baseline and both attempts |
| R5 | Declare and import one registry package with a matching lock and empty cache | Blocked 2, `dependency_ineligible` before install, zero attempts, fetches or undeclared-import findings for that package. Repeat with a populated cache for the same result. |
| R6 | Control passes once. Before its repeat, observe a different policy-allowed image on a safe worker. Keep the original plan and grant valid | Inconclusive 2, `environment_drift`, one completed attempt, record both profile digests and zero second launches |
| R7 | Missing lock with baseline trust only. Replay the original install once | Blocked 2, `generation_unapproved`, one install failure and zero lock writes or generation attempts |
| R8 | Any required resource controller is unavailable | Blocked 2, `unsafe_profile`, zero attempts |
| R9 | Control reaches stability once. Force owned container removal to fail and invoke verify again with the same grant while failure persists | Both invocations blocked 2, `cleanup_failed`, one launch total, journal retained and zero repeat launches. Clear the fault and require successful reconciliation before the next launch. |
| R10 | Approved launch-only correction leaves persistent HTTP 503 | Failed 1, `status_mismatch`, two failed readiness attempts with original expectation retained |

## Second review

The independent review requested changes against the working tree based on `8869a39`. These decisions refine F1–F8. The following checks remain prospective.

| Finding and impact | Decision and measurable acceptance | Runtime limitation |
| --- | --- | --- |
| S1 P1 Nested npm can bypass hooks | [Limit launch syntax](security-model.md#launch-resolution). Require both static rejection and [startup-through-shutdown coverage](#s1-runtime-acceptance), including direct Node delegation. | Wrappers and delegated launchers remain outside scope. |
| S2 P1 Another process can answer readiness probes | [Attribute the connection](validation-workflow.md#listener-attribution). Keep the expected service alive while another listener returns valid 200 responses. Require blocked 2, `listener_unattributed` and zero accepted samples. | M1 must demonstrate reliable observation with dropped capabilities. |
| S3 P1 Planned and observed digests can disagree | [Compare normalized profiles](architecture.md#drift-decisions). Changing only ephemeral IDs preserves both hashes. Initial safe mismatch blocks with `profile_mismatch` before launch. R6 covers later safe drift. Loss of a mandatory control between passes blocks with `unsafe_profile` and zero repeat launches. Both blocked cases exit 2. | Worker version changes may require new grants. |
| S4 P2 Missing start key may be valid | [Resolve npm start](security-model.md#launch-resolution). With no explicit start and a healthy root server.js, require implicit resolution and two clean control passes. With neither target, require a missing-target finding. Explicit start wins when both exist. | Test against the pinned npm release. |
| S5 P2 Recovery can race or miss an unrecorded ID | [Serialize recovery](security-model.md#serialized-recovery). Pass all [M1 crash windows](implementation-plan.md#m1-isolation-acceptance). A second supervisor exits 2 without reclaiming live resources. Ambiguous ownership blocks removal and launch. | Engine outage may delay reconciliation. |
| S6 P2 Ambiguous failure inputs can hide incorrect verdicts | Run R2, R3, R5, R6 and R9 exactly as specified. Assert counts, reasons, phase evidence and exit codes in all three outputs. | Requires deterministic fault injection and a controlled worker. |

### S1 runtime acceptance

The final P1 review found that a direct Node entry point can start and reap npm before readiness. Extend S1 with these synthetic cases. Use an approved matching profile, dependency-free v3 lock and valid baseline grant. Keep all failures blocked with exit 2, **zero Verified verdicts**, no further attempts and confirmed cleanup. Assert the reason in CLI, JSON and HTML.

| Case | Stimulus | Required evidence |
| --- | --- | --- |
| Outer script | `start` calls `npm run serve` with a failing `preserve` hook | `lifecycle_unsupported` before install, zero launches |
| Direct entry point | `start` is `node server.js`. The service invokes `npm run serve` with inherited suppression, waits for that child to exit and only then listens. The child’s `preserve` hook would fail during normal onboarding. | One baseline launch, `runtime_delegation` before any readiness credit, even if the child exits successfully or the service catches a denial |
| Shutdown | After three valid samples the service attempts the same delegation in its shutdown handler | One baseline launch, `runtime_delegation`, discard provisional readiness |
| Missing evidence | Disable coverage before preflight, then in a separate evaluation lose coverage after launch | `unsafe_profile` with zero launches, then `lifecycle_unproven` with one launch |
| Candidate repeat | After an approved repair passes once, inject the same brief delegation on the second candidate launch | Two candidate launches, `runtime_delegation` overrides the prior pass |

Run a separate positive control with the same direct entry point and no delegation or suppressed hooks. Require two attributed, fully observed clean passes and exit 0. M1 must establish that the chosen control captures short-lived and denied attempts within the existing privilege limits. Runtime feasibility remains open.
