# Validation workflow

All results below are expectations for future tests. Static analysis ends with findings and coverage. Only trusted local execution can establish readiness.

## Sequence for a proposed repair

```mermaid
sequenceDiagram
    actor User
    participant CLI
    participant Runner as Rootless Podman
    participant Report
    User->>CLI: Scan local snapshot
    CLI-->>User: Digest, findings and proposed actions
    User->>CLI: Trust exact digest
    CLI->>CLI: Recheck snapshot and isolation
    CLI->>Runner: Replay original instructions in fresh container
    Runner-->>CLI: Baseline phases and cleanup evidence
    CLI->>Report: Record baseline
    opt Reproduced blocker with supported correction
        opt Missing lock
            CLI-->>User: Repair blocked pending generation approval
            User->>CLI: Explicitly approve lockfile generation
        end
        CLI-->>User: Show minimal diff and candidate digest
        User->>CLI: Approve exact candidate
        loop Two independent attempts
            CLI->>Runner: Create fresh environment from candidate bytes
            Runner->>Runner: Install, launch, probe loopback and tear down
            Runner-->>CLI: Phase outcomes and cleanup evidence
            CLI->>Report: Append attempt
        end
    end
    CLI->>Report: Apply verdict rules and render outputs
```

Stop on failed isolation, changed bytes or incomplete cleanup. Preserve a refused or interrupted attempt. A passing unchanged baseline counts as attempt one for the control. Repeat it once in a fresh environment. A failed baseline never counts toward either candidate pass.

## Replay and probe

1. Freeze the original success criterion before considering edits. Validate the README working directory, exact supported command forms and reviewed npm scripts. Record policy flags separately from the documented commands.
2. Start each attempt with identical image, platform, limits and environment. Use a new container, workspace, home, npm cache and process tree. Never copy installed modules between attempts. Install with `npm ci --offline --ignore-scripts --no-audit --no-fund`. Run the documented launch command with npm script suppression for implicit hooks. Record launch termination separately from install failure.
3. Inside the same network namespace, use a fixed probe from the trusted image. For these fixtures, leave `PORT` unset and GET `http://127.0.0.1:3210/health` every 500 ms for at most 15 seconds. Allow one second per request within the deadline, cap the body at 64 KiB and reject redirects. Require a live service, HTTP 200 and exact parsed JSON equality to `{"ok":true}`. Ignore object key order and retain type and array order. Compare against the original contract on every attempt.
4. Retry transient startup failures within the deadline. Record status, mismatch class and elapsed time. A persistent 503, wrong body, premature exit or readiness timeout fails that phase. A missing runner or unavailable offline input blocks verification. Mark unreachable phases skipped with the preceding reason.
5. Tear down before the next attempt. Verify cleanup and compare the original digest. Keep both completed outcomes even when the first fails. Abort further execution on safety failures.

## Minimal change policy

Allow one README command replacement only when the intended launch target is unambiguous. A missing lock blocks repair by default. Trusted baseline replay may record the expected install failure. Only after explicit approval scoped to that dependency-free snapshot, generate `package-lock.json` via offline npm lock-only installation with scripts disabled in a separate disposable workspace. Validate the generated root metadata and reject extra dependencies or changes. Review the diff, freeze it once and reparse the candidate README. Reject changes to the health expectation, application code or unrelated files. Keep proposed patches outside the input tree.

## Fixture oracle

| Example | Static evidence | Original replay | Candidate and expected outcome |
| --- | --- | --- | --- |
| already-correct | No blocker | Install, launch and probe pass | No edit. Two clean original passes yield verified unchanged. |
| missing-lock | Neither supported lock exists | `npm ci` fails, launch and probe skipped | Blocked by default. With explicit generation approval, create a lock and request separate diff approval. Two clean passes yield verified repair. |
| stale-script | Missing `dev` script | Launch fails, probe skipped | Replace README command with `npm start`. Two clean passes yield verified repair. |
| undeclared-import | Bare import absent from declarations | Install succeeds, module loading fails before readiness | Failed baseline. Escalate package identity and intent. No automatic candidate. |
| bad-health | Missing `dev` and independent health mismatch | Launch fails, probe skipped | README-only correction exposes persistent 503 and `{"ok":false}` in both attempts. Repair fails. |

## Verdict rules

- **Verified** requires two clean passes for the identical tested digest, matched conditions and confirmed cleanup. A repair also requires reproduction of the original defect and an approved diff.
- **Failed** records a reproducible contract failure or a demonstrated baseline failure with no safe candidate. A corrected launch alone earns no readiness credit.
- **Blocked** covers policy denial, unsupported prerequisites, missing offline dependencies or unsafe cleanup. **Inconclusive** covers mixed results, insufficient attempts, ambiguous evidence or an unreproduced claimed defect. Preserve individual outcomes and reasons.
- The [Stage 1 repeatability target](success-criteria.md) requires three independent end-to-end evaluations per fixture, each following these rules. The 15 evaluation records include their own underlying attempts. Never pool passes across evaluations.
