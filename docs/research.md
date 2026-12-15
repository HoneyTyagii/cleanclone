# Research and differentiation

Reviewed primary documentation and a research abstract on 15 December 2026. This is a comparison of documented capabilities. No competing product was benchmarked and no user interviews were conducted.

| Existing approach | Relevant capability | Implication for CleanClone |
| --- | --- | --- |
| [GitHub Codespaces](https://docs.github.com/en/codespaces/setting-up-your-project-for-codespaces/adding-a-dev-container-configuration/introduction-to-dev-containers) | Dev containers specify tools, frameworks and forwarded ports. | Compare the declared environment with the contributor instructions, including when no configuration exists. |
| [repo2docker](https://repo2docker.readthedocs.io/en/latest/) | Inspects configuration files and builds a runnable image. | Treat environment creation as one step. Preserve the README’s outcome as a separate check. |
| [Renovate](https://docs.renovatebot.com/) | Automates dependency updates across ecosystems. | Identify missing declarations and stale launch instructions before recommending a version change. |
| [Knip](https://knip.dev/guides/handling-issues) | Detects unlisted dependencies, including imports masked by transitive installs. | Explain how a finding affects the startup path and handle conditional imports cautiously. |
| [Repo2Run](https://arxiv.org/abs/2502.13681) | Iteratively builds Docker environments and runs repository tests to refine a Dockerfile. | Automated setup and test feedback already exist. Evaluate the published onboarding path even when there is no test script. |

## Proposed differentiator

Give maintainers a reviewable account of the original instructions, the first blocker, independent downstream discrepancies, and the smallest justified change. Replay the original and revised paths in separate clean environments against the same expected outcome. For `bad-health`, show that a launch correction still leaves a failing HTTP contract. This is a product hypothesis, not a claim of market uniqueness.

## Evidence behind the checks

- [npm ci](https://docs.npmjs.com/cli/v11/commands/npm-ci/) requires an existing lockfile or shrinkwrap consistent with the manifest. Switching to a mutable install changes the reproducibility guarantee.
- [npm lifecycle scripts](https://docs.npmjs.com/cli/v11/using-npm/scripts/) can run during installation. Isolation must precede dependency installation.
- [Docker security](https://docs.docker.com/engine/security/) explains the exposure created by daemon control and host mounts. [GitHub Actions secure use](https://docs.github.com/en/actions/reference/security/secure-use) warns about untrusted checkouts in privileged workflows. These risks inform the [execution boundaries](requirements.md).

Open questions include how often these patterns appear in independent projects and whether maintainers accept a proposed patch. The five supplied examples cannot answer either question.
