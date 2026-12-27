# M4 · Offline report explorer

## Demo and evidence

Build with `npm run build`. Open `dist/index.html` directly or preview it with `python3 -m http.server 4173 --bind 127.0.0.1 --directory dist`. The [Vercel staging procedure](shipping.md) serves the standalone file at the site root. Keep subsequent deployments limited to that file. Keep its hashed script and stylesheet bytes intact.

The demo uses filtered JSON captured on 19 December 2026 from the trusted M3 integration workflows under rootless Podman. The five final reports contain 13 distinct runs. Each recorded confirmed cleanup. The source digests match the original fixture snapshots. Earlier steps to obtain grants are outside the final reports.

| Scenario | Observed sequence |
| --- | --- |
| Broken startup | Missing script, one README line changed, two ready runs |
| Healthy repository | Ready baseline and ready repeat with no patch |
| Missing lockfile | Failed install, separately approved offline lock generation, two ready runs |
| Undeclared dependency | Launch failure, skipped probe and manual review |
| Failed HTTP readiness | Missing script corrected, then two failed runs with 29 attributed 503 responses each |

Start with **Broken startup** and open **Guided demo**. The recorded baseline tries the README’s missing `dev` script. The proposed change uses the existing `start` script. Approval limits execution to reviewed inputs because setup commands can run code. Each replay starts in a fresh workspace under the same approved environment. Both must show sustained, attributed readiness and successful cleanup. A single lucky launch cannot verify a repair. **Diagnostics** searches and filters the original findings. **Repair diff** shows original and proposed lines plus the unified patch. Select a timeline entry to inspect its phases, limits, isolation, cleanup and HTTP samples. **Technical details** includes the original exit code and available digests. A successful repair can retain a blocker in the baseline diagnostics.

## Report boundary

The viewer performs no live scanning, installation, execution or approval. A recorded result describes one worker and input snapshot. Imported evidence is a claim by its producer. Schema checks and patch hashing cannot authenticate its origin. Use the CLI for fresh evidence.

The renderer precompiles the [scan](../src/scan/schema.json), [doctor](../src/doctor.schema.json) and [verification success](../src/verify.schema.json) schemas with Ajv. Both entry points use the same projection and consistency checks. Failed and partial M3 reports use envelope, finding and outcome checks because the M3 schema covers success only. The CLI returns 0 for a rendered report and 3 on invalid input or publication failure. It creates an owner-readable HTML file exclusively. With scripting disabled, a summary remains readable.

Imports accept UTF-8 version 1 reports up to 2 MiB, with at most 5,000 findings, four runs and 100 responses per run. The CLI and browser share [evidence validation](../src/evidence.js) and [canonical serialization](../src/canonical.js). Node uses its native SHA-256 implementation. The viewer bundles `@noble/hashes` locally. It checks the original evidence before field filtering and rechecks projected success reports, including when reopening HTML. Feasible doctor exports retain a compact profile. The viewer restores fixed policy constants and checks the environment digest before display. Changes to shared validator inputs affect future worker grants. The original recordings remain historical. Exports retain selected fields, shorten the npm executable path and omit raw logs, worker internals and unknown metadata. Filtering checks text with controls removed and with controls treated as separators. Known credential patterns and absolute paths are redacted. Imports expose environment variable names only. Review free text and relative filenames before sharing because arbitrary secrets cannot be identified reliably. A patch changed by filtering is rejected.

All report text is escaped. Embedded data escapes opening angle brackets. Content Security Policy allows only the bundled script and stylesheet by hash and denies network requests. No external runtime assets or persistent browser storage are required.

## Validation

The [desktop](screenshots/m4-desktop.png), [tablet](screenshots/m4-tablet.png) and [mobile](screenshots/m4-mobile.png) captures use 1440 × 980, 768 × 1024 and 390 × 844 viewports respectively. Screenshots cover dark and light themes. The design uses an original geometric C, stacked layers, visible focus outlines, native controls and reduced-motion support.

Local tests used Node 24, Chrome with Playwright, and a dedicated rootless worker with enforcing SELinux. Run the [README commands](../README.md#explore-a-report-offline) after installation. Browser tests use offline file URLs and check all scenarios and sections, keyboard operation, filters, imports, error handling, download isolation and reopening HTML. Browser coverage is limited to Chromium. Automated accessibility checks supplement manual inspection and do not establish full WCAG conformance.

On 19 December 2026, 135 unit and CLI cases, 58 Podman integration cases and five Playwright cases passed with zero failures or skips. These include all 183 earlier tests. A clean offline npm installation produced byte-identical demo HTML. An axe-core check of the four default scenario tabs in both themes reported zero violations under the selected WCAG A and AA rules. All 19 original fixture files matched the discovery commit. The final container, volume and recovery journal counts were zero.

An initial recording pass had one inconclusive follow-up control while the build inputs were changing. The five fixture cases passed in that pass and again in the full stable-input run. A browser assertion initially expected a shell-style assignment inside hostile text to be visible. Redaction removed it. The inert-markup test now uses a closing script tag and a bare image tag to exercise escaping independently of redaction.

## Review validation on 20 December 2026

The first 16 new regression cases failed on the original build. Further tests covered downloaded files, startup validation and interaction details. The final local run passed all 219 tests, including the previous 198, with zero failures or skips. Node 24.22.3 ran 142 unit and CLI tests. The rootless Podman suite passed 60 integration tests with SELinux enforcing. Chrome 157 passed 17 offline Playwright tests with CSP enabled.

| Review finding | Reproduction and correction |
| --- | --- |
| P1 evidence | Runtime, memory, planned status and extra response keys previously reached Verified. All were rejected, as were doctor samples spanning only 2 ms and a changed embedded run. |
| P1 privacy | A control-split synthetic credential and a parenthesized home path survived filtering. Neither appeared in the rendered report or JSON and HTML downloads. |
| P1 patches | A genuine CRLF plan previously failed rendering. LF and CRLF proposals at EOF now retain identical patch text and digest after both downloads. Git accepted each with `apply --check`. The split view flags a missing final newline. |
| P1 reflow | The header previously measured 330 px at 320 px. Compact actions fit all 40 narrow combinations without hiding page overflow. |
| P2 parity | Scan usage errors keep exit 3. Static results retain runtime constraints and variable names. Expanded attempts distinguish planned commands from observed versions, controls and outcomes. |
| P2 diagnostics | Both “script missing” and `script_missing` find one of two failed-readiness diagnostics. Clear filters resets the search. Empty and filtered-out states differ. |
| P2 interaction | Escape returns focus to Export. During a delayed read the viewer announces validation and disables stale exports. Errors distinguish size, format and inconsistent evidence. |
| P2 narrative | The opening explanation and five-step recording distinguish approved execution from local playback. The lock generation step explains separate approval and why probing is skipped. |
| P3 mobile | A [320 px new-file example](screenshots/m4-small.png) uses the full diff width for the proposed lockfile. Existing files retain both sides. |

Across five recordings, four sections, two themes and widths of 320, 390, 768 and 1440 CSS pixels, all 160 document widths matched the viewport. axe-core 4.14.1 reported zero violations under WCAG 2.0 and 2.1 A and AA tags. Only the separate audit context bypassed CSP to inject axe. Keyboard navigation through Export and the five-step startup tour passed at each width in both themes. These checks do not measure human comprehension or certify accessibility. The new captures use full-page screenshots.

All five integration workflows retained their documented outcomes. All 19 fixture files matched the discovery commit. No containers, volumes or recovery journals remained. The persistent supervisor lock file is expected.

## Final review corrections

The shared [success validator](../src/evidence.js) checks the closed M3 command sequence before displaying a successful result. The original README command, diagnostic line, baseline launch and removed line must agree. A script correction changes only that launch to `npm start`. A lock correction must create the exact root-only v3 lock authorized by the generation plan. Generation uses the baseline workspace. A repair requires a distinct workspace and separate execution grant. Both replays must match the candidate plan.

New reports retain schema version 1 and identify the approval format as `verify-m3-v2`. The [operation digest](../src/operation.js) uses the environment, operation variant, source digest, expected failure, exact npm arguments, HTTP contract, worker argv digest, workspace digest and applicable patch or generated lock digest. The runner recomputes it from live inputs before release. The viewer reverses the display abbreviation for npm and recomputes each successful plan using the reported hashes. Replan and review each operation after upgrading. Earlier approvals cannot authorize the new worker.

Historical M3 reports and the original recordings contain opaque execution hashes. The viewer checks command and correction semantics, workspace relationships, phases and grant equality. It labels historical imports as reported results because the original approval cannot be recomputed. A report omits private workspace bytes. Even a consistent report cannot authenticate the producer or prove that its claimed bytes ran. Obtain fresh CLI evidence for a trust decision.

Patch checks remove the unified diff marker and header prefix only from the inspection copy of each line. Unsafe content rejects the entire report before publication. The accepted patch retains its original line endings, EOF annotation and digest.

| Independent reproduction | Before | After |
| --- | --- | --- |
| Replace the candidate command with a nonexistent script, keeping approvals | Verified | CLI and browser reject |
| Replace the proposed launch and recompute just the patch digest | Verified | CLI and browser reject |
| Add an absolute home path directly after a diff marker | Visible in the page and both exports | Import rejected, previous exports clean, CLI exits 3 without creating HTML |
| Legitimate LF and CRLF at EOF | Accepted | Both downloads preserve exact bytes and pass Git applicability checks |

On 21 December 2026 the final run passed 239 tests with zero failures or skips. This included 159 unit and CLI tests, 61 rootless Podman integration tests and 19 offline Playwright tests. All five fresh workflows matched the recorded outcomes and their filtered reports passed re-import. A separate disposable CRLF copy reproduced the missing script, then passed two approved runs. The CLI-generated HTML and both browser downloads retained the exact applicable patch. The repeated 160-case layout and axe audit reported zero overflow and zero selected rule violations. SELinux was enforcing. Cleanup left zero containers, volumes or recovery journals.
