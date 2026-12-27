# Shipping CleanClone

## Public demonstration

The [Live Interactive Demo](https://cleanclone.vercel.app/) serves one standalone `index.html` from Vercel. Visitors explore [five recorded outcomes](m4-dashboard.md#demo-and-evidence) and inspect imported reports in their browser. Repository analysis and approved execution run through the local CLI. Software release qualification remains pending.

On 27 December 2026, the owner authorized deployment of [revision fed6ae5](https://github.com/HoneyTyagii/cleanclone/commit/fed6ae580b7531034ee528e1e9ed4ba1d82d1b0e). The staged deployment passed validation before promotion. The public domain pointed to `dpl_B4cqQE46QkEZVNLBeh4Xcnarqy9o`. Git integration was disconnected and the project had zero functions and zero configured environment variables.

- Public HTTPS returned 200 without authentication. The 237,439-byte response matched the reviewed HTML SHA-256, `40a28dcdeca56e4169b6a008a6a105e4ee5fdc768b1ed5e1725cae81653f464f`.
- After one page request, Chromium completed all five guides offline and reopened five JSON and five HTML exports. The content security policy blocked an injected script.
- Checks at 390, 768 and 1440 pixels found no horizontal overflow, unexpected requests or console errors. Requests for source code, the source archive, private evidence, configuration, checksums and the verification API returned 404.

## Rehearse the dashboard

Use a fresh Linux checkout with Node 24.22.3, npm 11, Git and Chrome. Review the [recordings](../demo/) and [notices](../THIRD_PARTY_NOTICES.md). Use a separate trusted operator session for Vercel. Keep credentials out of the build environment.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run check
npm run build
npm run test:browser
git rev-parse HEAD
sha256sum dist/index.html
```

Open the file directly. Follow the [one-minute walkthrough](release-readiness.md#60-second-walkthrough) starting with **Broken startup**. Check all five guides, the HTTP 503 counterexample, both themes and both download formats. Check the embedded data for sensitive content. The page processes imports locally. Hosting still sends ordinary request metadata to Vercel. Use the reviewed offline file for private work.

## Authorize a static demonstration

1. Protect main and restrict production access. Require passing main CI, review rights to display the content and record owner approval outside Git for the exact commit, HTML SHA-256, Vercel team and project. Record the previous good deployment URL and hash. Rehearsal values are never automatic approvals.
2. Use the existing `cleanclone` project in the approved Vercel team. Check the project ID and team in Settings. Leave Git disconnected, with no deploy hooks, environment variables, integrations, analytics or toolbar injection. Restrict who can deploy. Check deployment protection and domains. Confirm the production domain is `cleanclone.vercel.app`.
3. On a clean checkout of the approved main revision, repeat the build. Run the following Bash commands from the repository root. Supply the independently recorded values. The [local staging helper](../tools/stage-vercel.sh) refuses dirty trees, revision mismatches, linked inputs and changed HTML. It creates a new private temporary directory with only [Build Output API](https://vercel.com/docs/build-output-api) v3 metadata and one public asset. It has no deployment capability.

```bash
set -euo pipefail
revision='REVIEWED_FULL_SHA'
digest='REVIEWED_HTML_SHA256'
team='TEAM_SLUG'
project='EXISTING_PROJECT_ID'
git fetch origin main
test "$(git rev-parse FETCH_HEAD)" = "$revision"
site=$(bash tools/stage-vercel.sh "$revision" "$digest")
find "$site" -type f -printf '%P\n'
python3 -m http.server 4173 --bind 127.0.0.1 --directory "$site/.vercel/output/static"
```

Expect only `.vercel/output/config.json` containing `{"version":3}` and `.vercel/output/static/index.html`. Open `http://127.0.0.1:4173/` and repeat the offline checks. Stop the server with Ctrl+C. Never upload the checkout, release directory, private reports or source archive.

### Future owner operation only

Use a current [Vercel CLI](https://vercel.com/docs/cli/deploy) with the reviewed team and existing project ID. Inspect the public directory in a source dry run before upload. Expect only index.html. The separate metadata checks below cover the prebuilt envelope. If the CLI cannot inspect the inputs, stop and resolve the discrepancy. Refuse unexpected files, links, build steps or a new project prompt.

```bash
vercel deploy --cwd "$site/.vercel/output/static" --scope "$team" --project "$project" --dry --json
```

**The next command publishes a deployment URL.** Obtain explicit permission before running it. Even the first deployment can be production. `--skip-domain` defers domain assignment and provides no confidentiality. On the trusted workstation recheck the target, current main and the exact staged bytes immediately before upload.

```bash
git fetch origin main
test "$(git rev-parse FETCH_HEAD)" = "$revision"
test "$(find "$site" -mindepth 1 ! -type d -printf '%P\n' | sort)" = $'.vercel/output/config.json\n.vercel/output/static/index.html'
test -f "$site/.vercel/output/config.json"
test -f "$site/.vercel/output/static/index.html"
test -z "$(find "$site" -type l -print)"
printf '%s\n' '{"version":3}' | cmp - "$site/.vercel/output/config.json"
printf '%s  %s\n' "$digest" "$site/.vercel/output/static/index.html" | sha256sum -c -
vercel deploy --cwd "$site" --scope "$team" --project "$project" --prebuilt --prod --skip-domain
```

Record the returned immutable deployment URL. Check the team, project and deployment in Vercel. Fetch the root with `curl -fsS --compressed "$url/" | sha256sum` using the returned HTTPS origin as `url`. For a protected deployment use authorized access. Stop on a login page, redirect, changed hash, CSP error or unexpected network request. Recheck all five guides and exports. After owner confirmation, [promote](https://vercel.com/docs/cli/promote) that exact staged production deployment from its Vercel dashboard. Repeat the checks at the assigned public origin. Record both URLs, SHA, checksum and decision privately. Remove the temporary staging directory.

The operator controls authorization. Anyone with independent deployment credentials could bypass local instructions. Keep credentials off CI and unreviewed branches. The local rehearsal cannot verify hosting settings, availability, routing or live response bytes.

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

- **Before promotion** leave the previous domain assignment intact. Cancel pending deployments and remove any rejected deployment by its exact ID. A deployment URL may already be accessible.
- **Broken public demo** select the previous reviewed production deployment in Vercel and use [Instant Rollback](https://vercel.com/docs/cli/rollback). Hobby permits only the previous production deployment. Recheck the public hash, CSP and recorded outcomes. If rollback is unavailable, restrict access, remove the faulty deployment and repeat the full approval procedure on a reviewed revert with fresh CI. The initial deployment above has no earlier version to restore.
- **Possible disclosure** treat previously served data and downloaded artifacts as exposed. Remove affected hosted artifacts, rotate any exposed credentials and assess caches and logs before restoration.
- **Packaging or release defect** quarantine the affected bundle and retain its hashes. Direct users to the last authenticated, qualified version if one exists. Document affected revisions, issue a corrected version through the full review process and preserve existing tags.
- **Interrupted trusted run** withhold release, retain restricted evidence and follow [ownership-checked recovery](security-model.md#serialized-recovery). Confirm no managed containers, volumes or pending journals before repeating the full evaluation under valid grants. Never remove unrelated resources or relax enforcement to clear a failure.
