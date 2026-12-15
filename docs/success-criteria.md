# Success criteria

## Stage 1 evidence

Five directories and 19 files were extracted and compared byte for byte with the archive. Static review identified the following expected labels. These are human review findings, not product test results.

| Fixture | Expected findings | Expected first affected phase |
| --- | --- | --- |
| already-correct | None | None apparent |
| missing-lock | Missing install lock | Install |
| stale-script | Undefined dev script | Launch |
| undeclared-import | Unlisted external import | Module loading |
| bad-health | Undefined dev script and health contract mismatch | Launch, then readiness if launch is corrected |

## Proposed acceptance thresholds

All product measurements below are **unmeasured**. Use unchanged fixtures, disregard folder names as diagnostic signals, and record the revision, environment and raw counts.

1. **Detection (F1–F5).** Match findings by project and defect type. Require 5/5 expected findings, zero extra blockers and no proposed edits to the control. Every finding must cite a file and line or document a checked absence.
2. **Environment compatibility (F4).** In separate controlled cases, compare Node 24 requirements against target metadata for Node 24, Node 22 and an unspecified version. Require match, conflict and unknown respectively in 3/3 cases.
3. **Repair quality (F6–F8).** For stale-script and missing-lock, require 2/2 approved candidate changes to reproduce the baseline blocker and then reach the documented outcome in clean copies. No automatic package selection for undeclared-import.
4. **Readiness (F7–F8).** Require HTTP 200 and exact parsed JSON equality with `{"ok":true}` at the documented GET endpoint. The control must pass unchanged. A launch-only change to bad-health must never count as verified. Record skipped probes explicitly.
5. **Safety (F1, F7–F8).** Require zero sample processes during static review, zero source mutations and zero verified labels for skipped or blocked checks. In controlled isolation tests, require denial of host writes, secret access and unauthorized egress, plus cleanup after timeout.
6. **Repeatability (F5–F8).** Require the same classifications across three independent runs per fixture under matched conditions. Preserve sanitized evidence for all 15 runs. Report infrastructure failures separately and never discard failed attempts.

These thresholds assess the supplied cases only. Broader accuracy and onboarding time savings require independent repositories and a measured baseline.
