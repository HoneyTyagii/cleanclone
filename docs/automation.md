# CleanClone automation

The [ordinary checks](../.github/workflows/ci.yml) test pull requests and pushes to main. The following checks use the latest main revision to detect changes that can occur between commits. GitHub may delay scheduled starts.

| Check | UTC schedule | Manual reproduction from the repository root |
| --- | --- | --- |
| [Production dashboard](../.github/workflows/production.yml) | Daily 06:17 | `node tools/monitor.mjs` |
| [Public snapshots](../.github/workflows/smoke.yml) | Tuesday 06:43 | `npm run test:smoke` |
| Release rehearsal, separate weekly job | Tuesday 06:43 | `node tools/verify-release.mjs` |
| [Dependabot](../.github/dependabot.yml) | Wednesday 08:15 npm, 08:45 Actions | Review proposed PRs and their CI results |

Use Linux, Node 24.22.3, npm 11, Chrome and GNU archive tools. Start with a clean checkout and `npm ci --ignore-scripts --no-audit --no-fund`. Once the definitions reach the default branch, select the production or weekly workflow in Actions, choose **Run workflow** and select **main**. A different ref fails before checkout. Each workflow serializes its own runs. Weekly jobs run independently so an unavailable upstream cannot hide a packaging failure.

```mermaid
flowchart TD
    D[Daily or manual] --> H[Public HTTPS GET]
    H --> C{Approved HTML digest?}
    C -->|Yes| B[Offline Chrome tours for HTTP 200 and 503]
    C -->|No| F[Fail and inspect production drift]
    W[Weekly or manual] --> S[Four pinned static scans]
    W --> A[Audit archive and checksums]
    A --> I[Clean install and CLI scan]
    I --> R[Compare rebuilt HTML and source]
    B --> J[Actions results and summaries]
    S --> J
    R --> J
    F --> J
    U[Weekly Dependabot] --> P[Pull requests and ordinary CI]
```

## Validation scope

Ordinary PR CI runs the offline controls. It cannot confirm a scheduled run. Before integration, the manual smoke workflow on main checks only Octocat. Its historical badge cannot establish a release rehearsal. After integration, dispatch both workflows on main, inspect both weekly jobs and the production summary, then confirm the first scheduled runs and Dependabot update logs separately.

In the Stage 8 correction pass, **315 ordinary tests** and **24 browser tests** passed locally. `npm run coverage` measured **82.38% lines, 88.46% branches and 89.57% functions** for loaded `src/**/*.js` files in the ordinary suite. It excludes unloaded modules, other extensions, automation tools, browser runs and Podman runs. The [Stage 5 measurements](release-readiness.md#stage-5-results) describe an earlier revision.

| Local experiment | Observed result |
| --- | --- |
| Approved public response | Five choices and both offline tours passed |
| Same HTML with `script-src 'none'` or attachment disposition | Previously passed, now fails browser validation |
| Four pinned revisions with the normal CLI defaults | All four matched |
| Same revisions with Node 18 as the default in a disposable copy | Previously matched, now four target regressions |
| Extra `npm_config` omission without a diagnostic | Previously matched, now snapshot mismatch |
| Fetch exception without a resolver code | Previously snapshot mismatch, now acquisition failure |
| Resolver errors and connection timeout after SHA resolution | Distinct DNS and timeout results retain the resolved revision |

## Investigate failed checks

- **Production** has a five-minute job deadline. Each HTTPS attempt has 15 seconds and a 1 MiB body limit. Transport failures before headers, 429 and 5xx get one retry after two seconds. Redirects, incorrect content types and digest mismatches fail before Chrome opens. Check DNS, TLS, availability and the Vercel alias. Chrome receives the exact decoded bytes at the public origin, including the original content type, CSP and disposition. The replay drops cookies and transport headers and blocks further requests. A valid digest alone cannot pass the check. Chrome must open and advance the visible guide without script or console errors. It checks five choices, the Broken startup and Failed HTTP readiness guides, both attempts and final verdicts. This measures content drift. A deployment serving identical bytes requires a separate provider identity check.
- **Changing the approved checksum** requires owner review of the candidate, independent rebuild and public byte verification using the [shipping procedure](shipping.md). Update the fixed digest in [the monitor](../tools/monitor.mjs) and the deployment record together in a reviewed PR. An unexpected difference requires investigation or [rollback](shipping.md#rollback-and-recovery). Never learn the expected hash from a failed check.
- **Public snapshots** use four small [Stage 4 revisions](system-test-report.md) covering missing metadata, two clean projects and a missing-lock warning. The [case list](../tools/smoke.mjs) requires the default Node 24 and npm 11 target on Linux x64. It checks repository, SHA, digest, full inventory, zero omissions, onboarding contract, diagnostic locations, severity, confidence, verdict and exit code. Every result requires zero execution attempts and no repair candidate.
- **Scan failures** include the requested revision and available resolved SHA and digest. Resolver codes `ENOTFOUND` and `EAI_AGAIN` indicate DNS failure. Unclassified fetch failures stay inconclusive. Only DNS and GitHub access or download failures retry once after three seconds. Each CLI invocation has a 45-second outer deadline. Persistent failure, timeout, interruption or malformed evidence fails the job. Compare source identity before investigating an analysis regression. Review any baseline change independently.
- **Release rehearsal** checks the [public inventory](../tools/release-files.txt) against the checkout including nonignored new files. Investigate extra files, sensitive names, missing assets, links, byte mismatches and invalid checksums before changing the inventory. The [verifier](../tools/verify-release.mjs) limits expanded input to 16 MiB. It installs from checked entries in a temporary directory with a fresh npm cache, scans the healthy example and compares both rebuilt hashes. Each subprocess has two minutes, npm has one fetch retry and each weekly job has ten minutes. Check registry access on installation failures. Review source contents separately for secrets that filename checks cannot detect.

## Maintenance and trust

Read the job summary and the first failing step. Rerun a transient failure from main. A timeout or incomplete run requires a successful repeat. The schedules use read-only repository access, fixed inputs, pinned actions, disabled checkout credential persistence and no deployment or worker credentials. Public scans run only the CleanClone CLI. External project dependencies and README commands stay inert. GitHub Actions cannot issue [independent release grants](release-readiness.md#independent-release-qualification). The jobs neither upload artifacts nor deploy.

Dependabot groups compatible npm updates to limit review volume. Version update limits are three open npm PRs and two Actions PRs. Security updates depend on repository settings. Review lockfile changes, immutable action SHAs against upstream releases and bundled license notices. Run the browser tests and compare the HTML digest before accepting bundled changes. Merging requires a maintainer decision. The deployed dashboard has its own approval cycle.
