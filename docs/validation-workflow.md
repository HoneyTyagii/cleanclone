# Validation workflow

> The [M1 amendment](m1-amendment.md) covers the synthetic control. The [M3 amendment](m3-verification.md) allows normal npm lifecycle execution for a second closed local template with operation-specific approvals. General project execution remains blocked.

The sequence below defines expected behavior. Compare it with the [measured results](release-readiness.md#stage-5-results). Static analysis ends with findings and coverage. Only trusted local execution can establish readiness.

## Sequence for a proposed repair

```mermaid
sequenceDiagram
    actor User
    participant CLI
    participant Runner as Rootless Podman
    participant Report
    User->>CLI: Scan local snapshot
    CLI-->>User: Findings and proposed actions
    User->>CLI: Plan with expected worker profile
    CLI-->>User: Planned execution digest
    User->>CLI: Approve exact execution digest
    CLI->>CLI: Check isolation, hooks, dependencies and manifest
    CLI->>Runner: Preflight and replay approved baseline on match
    Runner-->>CLI: Baseline phases and cleanup evidence
    CLI->>Report: Record baseline
    opt Reproduced blocker with supported correction
        opt Missing lock
            CLI-->>User: Show planned generation digest
            User->>CLI: Approve generation digest
            CLI->>Runner: Preflight and generate offline on match
            Runner-->>CLI: Validated lock and cleanup evidence
        end
        CLI-->>User: Show minimal diff and candidate execution digest
        User->>CLI: Approve exact candidate
        loop Two independent attempts
            CLI->>Runner: Preflight fresh sandbox before candidate transfer
            Runner->>Runner: Install, guard launch through shutdown and check readiness
            Runner-->>CLI: Phase outcomes and cleanup evidence
            CLI->>Report: Append attempt
        end
    end
    CLI->>Report: Apply verdict rules and render outputs
```

Stop on failed isolation, changed bytes or incomplete cleanup. Preserve a refused or interrupted attempt. A passing unchanged baseline counts as attempt one for the control. Repeat it once in a fresh environment. A failed baseline never counts toward either candidate pass.

## Replay and probe

1. Freeze the original success criterion before considering edits. Validate the README working directory, exact supported command forms and reviewed npm scripts. Apply [execution eligibility](security-model.md#execution-eligibility) before every baseline, generation and candidate. Apply the [drift decisions](architecture.md#drift-decisions) to every operation and enforce [serialized recovery](security-model.md#serialized-recovery). Record policy flags separately from the documented commands.
2. Start each attempt with identical image, platform, limits and environment. Use a new container, workspace, home, npm cache and process tree. Never copy installed modules between attempts. Under the [M3 closed profile](m3-verification.md), install with `npm ci --offline --no-audit --no-fund` and launch with `npm start --offline` or replay the missing script with `npm run <name> --offline`. Preserve normal lifecycle semantics. The profile rejects hooks and delegation by construction. Only a separately approved lock generation uses `npm install --package-lock-only --ignore-scripts --offline --no-audit --no-fund`. Generation never launches a service. Record launch termination separately from install failure.
3. Inside the same network namespace, use a fixed probe from the trusted image. For these fixtures, leave `PORT` unset and GET `http://127.0.0.1:3210/health` every 500 ms for at most 15 seconds. Allow one second per request within the deadline, cap the body at 64 KiB and reject redirects. Require a live service, HTTP 200 and exact parsed JSON equality to `{"ok":true}`. Ignore object key order and retain type and array order. Require three consecutive successful responses spanning at least one second within the deadline. Reset the streak on any mismatch or transport error. Monitor the foreground npm process and identified service child continuously through the final sample and until controlled shutdown. Require a live process identity check immediately before shutdown. Unexpected exit fails the attempt even after a 200. Ambiguous ownership or daemonization blocks verification.
4. Retry transient startup failures within the deadline. Record status, mismatch class and elapsed time. At the deadline classify persistent non-200 responses as `status_mismatch` before inspecting their bodies. Persistent 200 responses with incorrect JSON yield `body_mismatch`. Premature exit or readiness timeout also fails the phase. A missing runner or unavailable offline input blocks verification. Mark unreachable phases skipped with the preceding reason.
5. Treat readiness as provisional. Continue guarding delegation throughout controlled shutdown. Confirm the launch tree is empty and consume all pending evidence before awarding a pass. If equivalence is uncertain, apply the [blocked verdict](architecture.md#lifecycle-verdicts) even after three healthy samples. Tear down before the next attempt. Verify cleanup and compare the original digest. For an approved candidate, complete both attempts even if the first has a contract failure. A baseline failure ends the original replay. Abort further execution on safety failures.

### Listener attribution

Before launch require a free endpoint in the private namespace. A trusted helper identifies the foreground Node process by its parent chain, executable, approved entry point, PID and start time. For each accepted sample use a fresh connection. Confirm that the sole matching listening socket belongs exclusively to that identity and that the server end of the probe connection belongs to it. Correlate the connection tuple and socket inode with process descriptors after accept and before sending the GET. Check listener identity before and after each sample. Discard responses when ownership cannot be established. A competing owner, inaccessible socket evidence or PID reuse blocks verification as `listener_unattributed`. For an attributed connection, confirmed service exit before stability takes precedence over a missing post-response listener and fails as `service_exited`. Record sanitized ownership evidence per sample. A healthy response alone cannot establish attribution.

## Minimal change policy

Allow one README command replacement only when the intended launch target is unambiguous. A missing lock blocks repair by default. Trusted baseline replay may record the expected install failure. Only after explicit approval of the generation execution digest for that dependency-free snapshot, generate `package-lock.json` via offline npm lock-only installation with scripts disabled in a separate disposable workspace. Validate the generated root metadata and reject extra dependencies or changes. Review the diff, freeze it once and reparse the candidate README. Reject changes to the health expectation, application code or unrelated files. Keep proposed patches outside the input tree.

## Fixture oracle

| Example | Static evidence | Original replay | Candidate and expected outcome |
| --- | --- | --- | --- |
| already-correct | No blocker | Install, launch and probe pass | No edit. Two clean original passes yield verified unchanged. |
| missing-lock | Neither supported lock exists | `npm ci` fails, launch and probe skipped | Blocked by default. With explicit generation approval, create a lock and request separate diff approval. Two clean passes yield verified repair. |
| stale-script | Missing `dev` script | Launch fails, probe skipped | Replace README command with `npm start`. Two clean passes yield verified repair. |
| undeclared-import | Bare import absent from declarations | Install succeeds, module loading fails before readiness | Failed baseline. Escalate package identity and intent. No automatic candidate. |
| bad-health | Missing `dev` and independent health mismatch | Launch fails, probe skipped | README-only correction exposes persistent 503 and `{"ok":false}` in both attempts. Repair fails. |

## Verdict rules

- Apply [exit precedence](architecture.md#exit-precedence) after aggregating phases. **Verified** requires two clean passes for the identical execution digest, matched conditions, complete lifecycle evidence and confirmed cleanup. A repair also requires reproduction of the original defect and an approved diff.
- **Failed** records two matching candidate failures or a demonstrated baseline failure with no supported correction. Missing authorization for a supported correction takes precedence as blocked. A corrected launch alone earns no readiness credit.
- **Blocked** covers policy denial, unsupported prerequisites, missing offline dependencies or unsafe cleanup. **Inconclusive** covers mixed results, insufficient attempts, ambiguous evidence or an unreproduced claimed defect. Preserve individual outcomes and reasons.
- The [Stage 1 repeatability target](success-criteria.md) requires three independent end-to-end evaluations per fixture, each following these rules. The 15 evaluation records include their own underlying attempts. Never pool passes across evaluations.
