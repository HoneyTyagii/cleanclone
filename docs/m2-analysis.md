# M2 repository analysis

## Input and output

Use the [scan CLI](../README.md#static-analysis) for read-only analysis of a standalone npm service. Local traversal uses Linux file descriptors under /proc, rejects links and special files, and checks for changes during reads. Before accepting the snapshot, a second descriptor-relative walk checks device, inode, change time, size, mode and membership. Avoid editing a project during collection. There is no filesystem-wide atomic snapshot.

An HTTPS github.com owner/repository URL selects unauthenticated public API access. An optional branch, tag or commit goes in `--ref`. CleanClone resolves the default branch when omitted, requests an archive by full commit SHA and follows at most two matching codeload redirects. It never checks out Git history, initializes submodules, loads project configuration, installs target dependencies or launches target commands.

The scanner processes tar entries in memory. Limits are 20 MiB compressed, 100 MiB expanded, 5 MiB per file, 5,000 entries, 64 path components, 1 MiB per API JSON response and a 30-second worker deadline. The worker has a 256 MiB old-generation heap limit. Snapshot SHA-256 covers sorted relative paths, executable bits and exact bytes with lengths. Exclusions include VCS metadata, node_modules, reports, credential files and dotenv files except .env.example. Names from the example inform documentation checks. Values stay out of findings. Keep reports private since paths, module names and variable names may identify a project.

The [version 1 schema](../src/scan/schema.json) describes static reports. Each contains a source digest when available, coverage, target, extracted contract, findings, a null candidate and empty runs. Line numbers start at one. Null indicates an absence or unavailable location. The CLI validates the report before publishing by rename. Incomplete evidence takes precedence over a confirmed blocker in the exit code. Findings retain their individual severity and confidence.

## Interpretation

- Node and npm targets default to the 24 and 11 major ranges. Supply a major, minor or patch version, or `unknown`. Compatibility requires a common version across the target and declarations. A conflicting declaration is reported and excluded from subsequent comparisons to avoid cascading errors. OS and CPU use the local platform. Compare engines, npm packageManager, .nvmrc, .node-version and explicit README versions.
- Recognize simple Markdown examples of npm ci, install, i, start and run. Alternatives and compound commands require review. A missing named script may still allow inspection of the start entry for independent defects. Explicit start takes precedence over root server.js.
- Inspect npm lockfile v3 and older v2 root metadata, direct versions and shrinkwrap precedence. A missing lock blocks npm ci. Lock generation requires separate approval and is unavailable in scan. Registry availability, transitive integrity, alias resolution and install feasibility remain outside static coverage.
- Follow literal JavaScript imports, re-exports and simple require calls from a direct Node entry. Exclude built-ins and self-references. Follow simple package-relative aliases and flag unresolved mappings. Treat dynamic or conditional references conservatively. Coverage is limited for custom loaders, generated files, unusual module resolution, code flow, frameworks and environment indirection.
- Compare direct process.env reads and simple destructuring with example assignments and documented names. A missing example is uncertain. The scanner records numeric PORT fallbacks. It checks a narrow GET contract with loopback URL, status and boolean JSON on one line against a single Node HTTP server with a literal rejecting guard and constant response. Runtime behavior always needs separate verification.
- A complete scan describes the supported rules. It confers no execution authorization. See the [M1 diagnostic control](m1-amendment.md) and the separate [M3 local verification profile](m3-verification.md).

## Local results on 17 December 2026

Three scans per original fixture produced identical classifications and digests. All 19 files matched ede1241. The scanner detected 5/5 expected findings with zero extra blockers. Node 24, 22 and unknown produced the three expected comparisons.

| Input | Findings | Exit |
| --- | --- | ---: |
| already-correct | None | 0 |
| bad-health | script_missing, health_mismatch | 1 |
| missing-lock | lock_missing | 1 |
| stale-script | script_missing | 1 |
| undeclared-import | undeclared_dependency | 1 |

Live public scans resolved octocat/Hello-World to `7fd1a60b01f91b314f59955a4e4d4e80d8edf11d` and HoneyTyagii/cleanclone main to `4c74b5a32a3dad3c3e2714cd63d352af19cab45e`. Both returned exit 2. The first lacked a root package.json. The second contained nested packages and multiple setup paths. The mocked tests also exercised rate limiting, rejected redirects, truncated streams, unsafe entries and size limits.

Before independent review, local validation passed 11 existing unit tests, 37 new static tests and 46 existing rootless Podman integration tests. The latter exercised trusted synthetic controls only. SELinux remained enforcing. The final inventory contained no containers, volumes or pending recovery journals.

## Independent review corrections · 17 December 2026

The first 22 regression tests reproduced all 11 review findings before implementation changes. Follow-up tests cover compound directory changes, inconsistent revision responses, evidence quality and listener binding. The complete suite passed 78 unit and static tests plus 46 trusted Podman tests, including all original 94. Zero failed or skipped. All 19 fixture files still matched `ede1241`.

| Priority and finding | Before | After and acceptance evidence |
| --- | --- | --- |
| P1 local consistency | Accepted an earlier file changed during traversal | Second walk rejects the controlled edit with snapshot_changed. |
| P1 tar validity | Accepted file/child conflicts and missing terminators | Reject both path orders. Require two zero blocks beyond the final padded member and a block-aligned stream. |
| P1 npm semantics | Stale lock blocked mutable installs. Required peer omitted | Only unambiguous npm ci makes stale direct metadata blocking. Check required peers and exempt explicitly optional peers. |
| P1 versions | 22+ and 18 or higher rejected Node 24. Disjoint 24.x ranges passed | Parse minimums and test a common semver candidate across constraints, including alternatives. Report the conflicting ranges. |
| P1 directory | Checked root scripts for a different package | Directory changes, including chained cd, yield incomplete coverage and suppress root package conclusions. |
| P1 modules | URL suffix gave false absence. createRequire and broken aliases escaped | Resolve relative ESM URL paths and follow imported Node createRequire bindings. Missing aliases and excluded targets require review. |
| P1 HTTP | Port mismatch and shadowed JSON passed | Compare the selected server's listen argument with the contract. Mismatches, uncertain host bindings and shadowed serializers yield incomplete coverage. |
| P2 environment | Aliases and later unguarded uses missed | Track simple const aliases. Deduplicate warnings after checking fallbacks. Never emit example values. |
| P2 reports | Invalid types and contradictory success validated | Schema cross-checks findings, severity, coverage, reason, verdict and exit. Completed GitHub reports require a repository, SHA and digest. |
| P2 provenance | Archive failures lost the resolved SHA | Send resolution to the parent before downloading. Preserve repository and SHA on rejection, leave the digest null. Reject mismatched explicit SHAs. |
| P2 README context | Negated instructions counted as steps | Ignore explicitly negated inline commands. Provide stage-specific advice for acquisition errors and directory ambiguity. |

### Pinned repository comparison

All five earlier archives reproduced the same snapshot digests. Each returned exit 2 before and after. The Express repeat removed two erroneous confirmed blockers. A successful download alone cannot establish an onboarding sequence.

| Repository and SHA prefix | Remaining coverage limits |
| --- | --- |
| expressjs/express 43fca52 | Generated application directory changes, multiple setup paths, unsupported commands and excluded npm settings. The Node minimum and generated app's start command no longer produce root conflicts. |
| sindresorhus/slugify 99b35c2 | Library consumption example, excluded npm settings and no single service launch. |
| render-examples/express-hello-world 039c347 | Alternate package structure and unsupported commands without a single npm setup sequence. |
| Azure-Samples/nodejs-docs-hello-world ab86951 | Direct entry found, but no recognized installation and launch pair. |
| pallets/flask 49943b5 | Python project without a root npm manifest or npm steps. |

Two previously rejected acquisitions retained their SHAs on retry. github/gitignore at 2dd7806 returned unsafe_snapshot under the path and entry checks. The generic rejection does not identify the particular entry. npm/cli at 7acc377 exceeded a snapshot limit. Neither result includes a snapshot digest.

### Additional public projects

The sample deliberately includes small Node projects with simple npm instructions. It measures supported cases, not population-wide accuracy. Every scan used public data only. No target commands ran.

| Repository and SHA prefix | Exit | Result |
| --- | ---: | --- |
| BigSkyCoder2003/challenge10_1CS493 bb977b7 | 0 | index.js, complete with no findings |
| DialloAbdourahman/hello-world bf0f58c | 0 | index.js, complete with no findings |
| AhmedmmAli/node-hello-world a3d50d9 | 0 | app.js, missing lock warning for npm install |
| kintohub/express-example ee1a07a | 2 | Multiple install and launch steps, ambiguous GET and unsupported lock version |
| bahmutov/hello-world 35b48bf | 2 | Directory change and excluded npm settings |
| jimbol/simple-node b03d583 | 2 | Unsupported commands, unclear installation and unsupported lock version |
| tairov/sample-node-app 4ca3238 | 2 | Directory change, unclear steps and ambiguous GET |
| able8/hello-nodejs 5bc61bf | 2 | Several command forms, uncertain ordering and unsupported launch. The scanner also flagged version conflicts requiring contextual review. |
| UlfLabudda/Hello-World c8742aa | 2 | Route list lacks a single supported HTTP expectation |
| code14214/test-project-4 a76d530 | 2 | Directory changes, unsupported commands, unclear installation and ambiguous GET |
| sharun004/nodejs 1d1f3c5 | 2 | Placeholder checkout directory cannot be established |
| Nanikss/node-docker-app 251d16f | 2 | Multiple command sequences, unsupported commands and directory changes |

Static analysis intentionally leaves custom loaders, complex alias maps, dynamic ports, arbitrary serializers, shell evaluation and runtime verification outside its guarantees. An incomplete result calls for review. A complete result covers the supported static checks only.

## Final acceptance corrections · 18 December 2026

The first 16 new cases produced 14 failures and two passing controls before correction. Three further cases exposed a mutable factory binding and an imported serializer alias, while a late directory replacement was already rejected. All 19 now pass.

| Finding | Previous behavior | Corrected behavior |
| --- | --- | --- |
| P1 containment | A symlink swap above the root redirected reads | Open every component from the filesystem root through a pinned descriptor with no symlink following. Recheck root identity after both walks. The swap test observes zero file reads. |
| P1 version expressions | A range prefix produced a false Node 24 conflict | Evaluate the full expression, including `18 - 24` and `22 \|\| >=24.1.0`. An unfinished comparator yields unknown. |
| P1 module resolution | CommonJS loaders hid dependencies and relocated loaders searched the wrong directory | Recognize Node module factories, resolve from the caller or a literal relative URL anchor and follow the selected file. Unresolved anchors or mutable factory bindings require review. |
| P1 HTTP evidence | A replaced serializer could hide or invent a response mismatch | Check for writes to JSON or stringify across visited modules, including simple aliases. Return health_unknown for both response polarities. |
| P2 archive consistency | A second archive contributed extra files | Reject zero headers between entries. Check block boundaries outside file data so zero-filled payloads remain valid. |
| P2 report consistency | An unresolved directory or repeated install passed validation | Validate during report construction. Complete coverage requires the root directory and exactly one installation followed by one launch. Specific acquisition reasons require matching findings. |

Local validation passed 97 unit and static tests and 46 trusted rootless Podman tests, including all 124 earlier cases. Zero failed or skipped. All 19 fixture files matched `ede1241`. SELinux stayed enforcing. No containers, volumes or pending journals remained.

Two read-only repeats of the 19 pinned public inputs above reproduced the documented classifications. Three completed, 14 required review and two failed acquisition with their resolved SHAs retained. All 17 acquired snapshot digests matched earlier records. These counts measure this selected corpus only.

Descriptor checks detect observed changes without guaranteeing an atomic filesystem snapshot. Static resolution covers simple bindings and literal in-project anchors. Arbitrary aliasing, runtime mutation and dynamically constructed paths remain outside the supported model. No analyzed code ran.
