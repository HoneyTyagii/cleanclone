// M3 commits to private bytes by hash so a report can reproduce an approval
// without publishing the source tree, lock contents or worker program.
export function operationPlan(input, argvDigest, digest) {
  return {
    argvDigest,
    workspaceDigest: digest(input.files),
    ...(input.lock !== undefined
      ? { expectedLockDigest: digest(input.lock) }
      : {}),
    install: input.install,
    start: input.start,
    contract: input.contract,
  }
}

export function operationDigest(
  environment,
  variant,
  sourceDigest,
  failure,
  patchDigest,
  plan,
  digest,
) {
  const {
    argvDigest,
    workspaceDigest,
    expectedLockDigest,
    install,
    start,
    contract,
  } = plan
  return digest({
    kind: 'verify-m3-v2',
    environment,
    variant,
    sourceDigest,
    failure,
    argvDigest,
    workspaceDigest,
    install,
    start,
    contract,
    ...(patchDigest !== undefined ? { patchDigest } : {}),
    ...(expectedLockDigest !== undefined ? { expectedLockDigest } : {}),
  })
}
