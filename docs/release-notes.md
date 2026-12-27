# CleanClone preview release notes

**Unreleased working draft.** Linux users can scan a local npm project or public GitHub snapshot. Maintainers can inspect file-level diagnostics, compare a proposed correction with the original and export evidence for review.

## Try the preview

Open the prepared `index.html` in a browser and choose **Guided demo**. It contains five recorded outcomes and needs no backend. For a fresh static scan, extract `cleanclone-source.tar.gz`, enter `cleanclone/` and follow the [quick start](../README.md#quick-start). Check both files against an independently obtained checksum list before use.

## What to try

- Scan a public GitHub revision or local npm package for setup conflicts, including stale commands, missing dependencies and runtime constraints.
- Follow **Broken startup** through a one-line README correction and two clean passes. Then open **Failed HTTP readiness** and expand a repair attempt under **Verification**. The same correction launches the service, but HTTP 503 fails the original health check.
- Review saved JSON locally or export a standalone HTML report. The five built-in examples replay recorded results. The viewer has no execution backend.

## Compatibility

- Use Node 24 and npm 11 on Linux. The development CLI version is `0.1.0-m1`. Identify this rehearsal by source checksum. Choose a release version before tagging.
- Static analysis covers single-package npm projects and has [documented limits](m2-analysis.md). Public URLs stay static. Verification is restricted to an [approved local template](m3-verification.md).
- Regenerate plans after input or worker changes. Current grants use `verify-m3-v2`. Historical reports have limited binding evidence. Imported JSON can be internally consistent and still lack trustworthy provenance.
- Keep private reports and operational policy outside shared directories. The offline viewer filters data, but paths and package names can identify a project.

## Release gates

The project license, final reviewed revision and independent trusted evaluation remain open. Review the [shipping procedure](shipping.md), [acceptance checklist](release-readiness.md#release-acceptance-checklist) and [third-party notices](../THIRD_PARTY_NOTICES.md) before distribution.
