# CleanClone

CleanClone is a Linux CLI for checking Node.js setup instructions. The M2 scanner reads a local directory or public GitHub repository. The M1 doctor runs only its built-in synthetic controls.

## Static analysis

Use Node.js 24 and npm 11. Install CleanClone's own dependencies from this checkout with `npm ci --ignore-scripts --no-audit --no-fund`. Run the scanner from the checkout.

```sh
node src/cli.js scan examples/already-correct
node src/cli.js scan examples/bad-health --json
node src/cli.js scan examples/stale-script --target-node 22 --target-npm 11
node src/cli.js scan https://github.com/octocat/Hello-World --ref master
```

Each scan writes a private JSON report outside the input and prints its location on stderr. Use `--out ../new-report` to select a fresh directory with an existing parent. Use `--json` for machine-readable stdout. Exit 0 indicates complete static coverage with warnings at most, 1 confirmed blockers, 2 incomplete coverage and 3 invalid arguments or report failure.

Run `npm test` for the unit, fixture and mocked GitHub tests. See [M2 scope and results](docs/m2-analysis.md) for supported inputs, limits and interpretation.

## M1 local setup

Use Node.js 24, npm 11 and a local rootless Podman engine with cgroup v2, CPU, memory and PID delegation, seccomp and util-linux flock. The image helper uses GNU tar, Bash, ldd and the system Node and npm installations under /usr/bin. Run from the checkout.

```sh
npm ci --offline --ignore-scripts --no-audit --no-fund
npm start -- --help
node src/cli.js --version
npm test
node src/cli.js doctor
```

The last command reports engine capabilities and exits 2 without an image. The executable entry point is `src/cli.js`. No compilation is required.

## Synthetic isolation checks

Inspect the helper before running it. It imports the installed system runtime, npm, shell and shared libraries into local Podman storage. Use only the full image ID returned by this trusted build. The helper creates a new local image on each invocation.

```sh
probe_image=$(bash tools/probe-image.sh)
node src/cli.js doctor --image "$probe_image"
CLEANCLONE_TEST_IMAGE="$probe_image" npm run test:integration
```

The reviewed worker requires enforcing SELinux and the root-owned default seccomp policy at `/usr/share/containers/seccomp.json`. Its SHA-256 is pinned in [security.js](src/security.js). A distribution update that changes this policy requires review and a new plan.

The current synthetic profile pins Node v24.22.3 and npm 11.19.1 inside the image. Other runtime versions block the comparison. For a repeat, append `--expect sha256:<64 lowercase hex digits>` to the image command using an independently reviewed execution digest. This optional check only applies to the synthetic diagnostic.

Run the integration suite serially on a dedicated worker with a private IPv4 address. It briefly opens ephemeral TCP listeners on host loopback and a private interface, accepts controls from the same address and checks denial from the container. Allow several minutes. The probe fills private tmpfs mounts, exercises CPU throttling, exhausts a container PID quota, triggers a controlled cgroup OOM kill and compares synthetic npm hooks. The engine timer test runs for about 90 seconds. Tests include interruption and recovery. A private lock and recovery journal live in `~/.cleanclone-m1`. Retain the image for repeat runs or remove that exact image with `podman image rm "$probe_image"` after testing.

### Closed lifecycle control

The original doctor diagnostic deliberately reproduces a skipped hook and returns `lifecycle_unproven` (exit 2). The separate [closed control](docs/m1-amendment.md) requires enforcing SELinux and a local, reviewed scratch image. Use the image ID from the preceding commands.

```sh
node src/cli.js doctor --image "$probe_image" --plan
```

Expect `approval_required` (exit 2) and no new containers. Review the reported image, worker, policySpec files, commands, contract and build hashes against trusted inputs. Only after review, set `reviewed_digest` to the exact `executionDigest` including its `sha256:` prefix.

```sh
node src/cli.js doctor --image "$probe_image" --approve "$reviewed_digest"
```

Exit 0 with `feasible` means two successful synthetic trials with confirmed cleanup. It grants no permission to run any project. Exit 1 indicates a failed diagnostic, 2 means blocked or inconclusive and 3 means invalid usage or internal failure. See [M1 results](docs/m1-feasibility.md) and the [approved gates](docs/implementation-plan.md#m1-isolation-acceptance).

## Local repair verification

Use the reviewed image above and a trusted local service matching the [M3 profile](docs/m3-verification.md). The CLI prints one JSON report per invocation. Review the source, image, worker controls, planned commands and GET contract. Each approval value includes its `sha256:` prefix. After upgrading to the dashboard release, regenerate and review plans for the new `verify-m3-v2` approval format.

```sh
node src/cli.js verify examples/stale-script --image "$probe_image" --plan
node src/cli.js verify examples/stale-script --image "$probe_image" --trust "$baseline"
node src/cli.js verify examples/stale-script --image "$probe_image" --trust "$baseline" --approve "$candidate"
```

Set `baseline` from the reviewed `plans.baseline.executionDigest`. Inspect the reproduced failure and `candidate.diff` before setting `candidate` from `plans.candidate.executionDigest`. Print the unified diff from a saved private report with `jq -r '.candidate.diff' report.json`. Keep reports outside the input directory. Missing locks need an additional approval described in the M3 guide.

Run `npm test` and then `CLEANCLONE_TEST_IMAGE="$probe_image" npm run test:integration`. Integration tests serialize both suites and authorize only trusted controls and reviewed fixture inputs, including a temporary HTTP 204 variant.

## Explore a report offline

With Node 24 and the dependencies installed above, run `npm run build` and open `dist/index.html`. The **Recorded demo** menu switches between five local fixture recordings. Choose **Broken startup** and **Guided demo** to follow the missing script through a one-line repair and two independent attempts.

[Desktop preview](docs/screenshots/m4-desktop.png) · [Tablet](docs/screenshots/m4-tablet.png) · [Mobile](docs/screenshots/m4-mobile.png)

Use **Import JSON** for an existing scan, verification or doctor report. The viewer reads it locally. **Export** saves the selected report as filtered JSON or a single offline HTML file. To render directly from the CLI, use a new output directory and run the commands individually. The sample scan returns exit 1 for a confirmed blocker.

```sh
node src/cli.js scan examples/stale-script --out ../cleanclone-scan
node src/cli.js report ../cleanclone-scan/report.json
```

Open the resulting `report.html` beside the JSON. The renderer refuses to overwrite an existing file. For browser tests, install Chrome or run `npx playwright install chromium`, then run `npm run build` and `npm run test:browser`. See the [dashboard guide](docs/m4-dashboard.md) for privacy, compatibility and measured results.

## Automated checks

On Linux with Node 24 and npm 11, run these from the repository root. Use a fresh checkout. Keep npm's cache from installation for the warm-cache regression.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run check
npm run coverage
npm run build
npm run test:browser
npm audit --audit-level=high --include=dev
```

`npm run check` checks JavaScript syntax, the original Git fixture tree and local documentation links. Coverage runs the same unit, CLI, schema, fixture and mocked acquisition suite as `npm test`. Mandatory suites fail on skips, TODOs, empty files or incomplete results. Browser tests need Chrome or Playwright Chromium. Run `npm run test:smoke` separately for a network-dependent, fixed-revision GitHub scan.

These commands do not verify container isolation. Use the [M1 setup](#m1-local-setup) only on a trusted dedicated host after reviewing the checkout. See [M5 automation](docs/m5-testing-automation.md) for the separate grant-based gate, regression matrix and local measurements.
