# Shipping CleanClone

**Preparation only.** The static demonstration and the software release have separate approval paths. The demonstration shows [five recorded outcomes](m4-dashboard.md#demo-and-evidence). Trusted verification requires a reviewed local worker. Neither a Pages deployment nor a green hosted test run grants execution authority.

## Readiness on 26 December 2026

| Path | Local evidence | Remaining gates |
| --- | --- | --- |
| Static demo | Chrome loaded `/cleanclone/` once, then completed all five guides offline at 320, 390, 768 and 1440 px in both themes. All 160 section layouts fit their viewport. CSP blocked an unapproved inline script. | Pages was disabled, main had no protection and the deployment environment and approval variable were absent. Owner configuration, content approval, a manual dispatch and a live URL check are pending. |
| Workflow | Actionlint passed. Local Bash tests of the workflow steps accepted the reviewed file and rejected mismatches, reruns, other refs, a symlink and missing approval. | Artifact upload, environment review, OIDC and deployment still require a GitHub run. |
| Software | The preview still identifies itself as `0.1.0-m1`. The test worker provides local regression evidence. | Owner terms and version, approved release SHA, independently reviewed image, dedicated worker, external grants and final sign-off are pending. |

## Rehearse the dashboard

Use a fresh Linux checkout with Node 24.22.3, npm 11, Git and Chrome. Inspect the [recordings](../demo/) and [notices](../THIRD_PARTY_NOTICES.md) before approving public display. Keep local imports, reports, grants and evidence outside the site.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run check
npm run build
npm run test:browser
sha256sum dist/index.html
preview=$(mktemp -d)
mkdir "$preview/cleanclone"
install -m 0644 dist/index.html "$preview/cleanclone/index.html"
python3 -m http.server 4173 --bind 127.0.0.1 --directory "$preview"
```

Open `http://127.0.0.1:4173/cleanclone/`. Start on **Broken startup** and follow the [one-minute walkthrough](release-readiness.md#60-second-walkthrough). Check all five choices, the diff and the HTTP responses under **Verification**. Test both themes on a phone-sized screen. Stop the server with Ctrl+C and open the saved HTML directly. The page embeds the viewer, data, styles and notices. Preserve its exact bytes so the script and style hashes in its Content Security Policy stay valid. The page processes imports locally. Visiting a hosted page still sends an ordinary web request to the host. Use the reviewed offline file for private work.

## Authorize a static demonstration

The [Pages workflow](../.github/workflows/pages.yml) runs only by manual dispatch. Its intended project URL is `https://honeytyagii.github.io/cleanclone/`. GitHub supplies the project prefix. The artifact root must contain exactly `index.html`. There is no nested `cleanclone` folder in the upload.

### Owner setup before the first deployment

1. Confirm permission to display the code, notices and recordings. Approve the public scope and decide who can authorize the site. Protect `main` and require review of workflow, lockfile, build and recording changes. Restrict repository administration and Actions variable edits to trusted operators.
2. Configure [GitHub Pages with GitHub Actions](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages). Configure the [github-pages environment](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments) with selected deployment branches limited to `main`, no tags, a required reviewer and administrator bypass disabled. Enable prevention of self-review when a separate reviewer is available. For a solo static preview the owner can review their own dispatch if the environment permits it.
3. Verify the actual settings before dispatch. An environment name in YAML alone cannot enforce reviewer rules. A branch with modified workflow code can change its own checks. The protected branch, access permissions and environment rules are part of this boundary. Keep the environment free of secrets and trusted-worker credentials.

### One authorized deployment

1. Require successful main CI for the intended commit. On a separate clean checkout of that exact SHA, complete the rehearsal and review the rendered HTML, embedded data and CSP. Record the prior good revision and dashboard checksum for rollback.
2. The owner sets the repository Actions variable `CLEANCLONE_PAGES_APPROVAL` to `<40 lowercase commit hex digits>:<64 lowercase HTML SHA-256 hex digits>`. Use the first field of `sha256sum dist/index.html` after the colon. This value is public metadata. Its integrity depends on control of the repository settings.
3. In Actions, select **Deploy recorded dashboard**, choose **Run workflow** on `main` and enter the full reviewed commit as `revision`. Pushes and PRs cannot invoke this workflow. A different repository, branch, revision or retry fails the initial guard. Build has read-only contents access, disables npm install scripts and credential persistence, and runs the fixture and browser checks. A fresh directory receives one regular HTML file. Its digest and commit must match the configured pair before upload. The temporary Pages artifact has one-day retention.
4. Before approving the environment job, compare the run SHA, current main tip and displayed HTML digest with the reviewed pair. Reject stale or duplicate requests. The deploy job receives only Pages write and OIDC token permissions, performs no checkout and consumes the same run’s artifact. Keep the release archive, checksum list and private material off Pages.
5. After success, fetch the exact deployment URL reported by GitHub. Compare the decoded HTML bytes with the reviewed hash, then repeat the walkthrough. Record the run URL and checksum. Clear the variable after use or cancellation. The variable allows fresh dispatches for that pair until cleared. Cancel queued and active requests explicitly since clearing it cannot revoke an existing upload.

## Prepare the software release

The owner must choose distribution terms and a version, review rights, and include the approved license in the [source inventory](../tools/release-files.txt) before freezing the release. Keep npm publishing disabled. Prepare the [draft notes](release-notes.md) against the final revision with version, full SHA, asset names, qualification evidence, limitations and links that resolve from the eventual release page.

From a clean checkout use the [rehearsal commands](release-readiness.md#reproduce-the-rehearsal). The [packager](../tools/release.sh) requires a new destination. It normalizes file modes, ownership and times, removes gzip timestamps and builds the HTML independently.

| File | Acceptance check |
| --- | --- |
| `index.html` | Matches the reviewed build byte for byte and works offline. |
| `cleanclone-source.tar.gz` | Matches the allowlist under one `cleanclone/` root. Inspect entries, documentation, notices, fixture bytes and sensitive exclusions. |
| `SHA256SUMS` | Both files verify. A second build from the extracted source yields the same two hashes. |

For a fresh install, obtain authenticated checksums through the approved channel. In a new directory containing the three files, verify the checksums before extraction. Use Bash with GNU tar and coreutils.

```sh
set -e
sha256sum -c SHA256SUMS
tar -tzf cleanclone-source.tar.gz
tar -xzf cleanclone-source.tar.gz
cd cleanclone
npm ci --ignore-scripts --no-audit --no-fund
node src/cli.js scan examples/already-correct
npm run build
cmp dist/index.html ../index.html
npm run release:prepare
cmp release/SHA256SUMS ../SHA256SUMS
```

Expect a complete scan with four files and exit 0. The Git tree check needs the original checkout. Archive checksums detect byte changes. Authenticate their origin separately. Retain immutable copies of the reviewed assets and approval records. Distribution requires the [release checklist](release-readiness.md#release-acceptance-checklist) and explicit owner approval.

## Independent qualification

A solo developer can rehearse packaging, run regression tests and prepare the static preview. Independent release sign-off requires another trusted authority to review the inputs, issue grants outside the evaluation worker and assess the resulting evidence. A second machine operated solely by the same developer provides isolation but cannot establish independent review. The gate checks consistency and file ownership. It relies on the operator for policy provenance, reviewer independence and worker custody.

| Responsibility | Decision or work |
| --- | --- |
| Owner and reviewer | Freeze a clean, reviewed commit with successful CI. Approve the image contents, ID, manifest and worker configuration. Record decisions outside Git. |
| Preparation operator | Use separately authorized disposable preparation to establish expected plans. Review the exact patch and frozen GET before granting candidate execution. Preserve the missing-lock denial before approving generation. |
| Independent approver | Supply a protected expiring JSON policy through a trusted channel. Inspect the final evidence and artifact checksums. |
| Dedicated worker | Automatically preflight, recompute plans, compare grants, evaluate three rounds, check cleanup and emit private summaries. |

Follow the [step-by-step procedure](release-readiness.md#independent-release-qualification) and [policy fields](m5-testing-automation.md#trusted-verification). Transfer the same reviewed image to an equivalent ephemeral worker. A new import can change its ID. Compare the kernel, architecture, controllers, Podman and OCI runtime versions, [seccomp bytes and enforcing SELinux](../src/security.js), flags, image manifest and [worker builds](../src/runner.js). A mismatch requires investigation and fresh review. Never derive replacements from the evaluation under test.

The policy covers **nine distinct operation grants** across five sources. Each operation binds its argument and execution digests. The two candidate repeats reuse the same authorization for an identical plan.

On the authorized preparation host, capture the [full CLI plans](m3-verification.md#local-workflow) after each separately reviewed step. The baseline plan alone cannot supply every later grant. Record `source.digest`, `environmentDigest`, the raw image ID from `worker.imageId`, and each operation's `plans.<variant>.argvDigest` and `executionDigest`. Compare `candidate.patchDigest` with the reviewed correction. For missing-lock, review `plans.generate.expectedLockDigest` against the expected lock content. These are structured [operation hashes](../src/operation.js), distinct from the archive checksums. The external approver must authenticate the prepared inputs and authorize the exact evaluation set. The [gate](../tools/evaluations.mjs) accepts an external file without checking a digital signature.

| Source | Required grants | Expected observation per round |
| --- | --- | --- |
| already-correct | baseline | Two clean original passes |
| stale-script | baseline, candidate | Missing script, then two passes |
| missing-lock | baseline, generate, candidate | Missing lock, approved offline generation, two passes |
| undeclared-import | baseline | Manual review after failed launch |
| bad-health | baseline, candidate | Both corrected launches fail with HTTP 503 |

Bind the policy to the full revision, reviewed image ID, environment digest and expiration. Include the patch digest for each candidate and the expected lock digest for generation. Store the policy outside the checkout, owner-only (0600), at most 64 KiB. Ensure more than 390 seconds remain before each evaluation. The [gate](../tools/evaluations.mjs) must exit 0 with 15 records, 39 distinct attempts, expected outcomes and confirmed cleanup. Preserve partial records on failure. Local regression grants and hosted inventory cannot substitute for this policy.

## Rollback and recovery

- **Before deployment** cancel any pending jobs, clear the approval variable and preserve the prior site. Resolve checksum or CI failures at their source. Start a fresh dispatch after review.
- **Broken public demo** use [Unpublish site](https://docs.github.com/en/pages/getting-started-with-github-pages/unpublishing-a-github-pages-site) for urgent containment. Cancel pending deployments and disable further dispatch until reviewed. Restore known-good inputs through a reviewed revert on main. Require fresh CI and approval for the new commit and rebuilt HTML. Verify the restored URL, CSP and recorded outcomes.
- **Possible disclosure** treat previously served data and downloaded artifacts as exposed. Remove affected hosted artifacts, rotate any exposed credentials and assess caches and logs before restoration.
- **Packaging or release defect** quarantine the affected bundle and retain its hashes. Direct users to the last authenticated, qualified version if one exists. Document affected revisions, issue a corrected version through the full review process and preserve existing tags.
- **Interrupted trusted run** withhold release, retain restricted evidence and follow [ownership-checked recovery](security-model.md#serialized-recovery). Confirm no managed containers, volumes or pending journals before repeating the full evaluation under valid grants. Never remove unrelated resources or relax enforcement to clear a failure.
