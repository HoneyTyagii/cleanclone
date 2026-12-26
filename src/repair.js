import MarkdownIt from 'markdown-it'
import { createTwoFilesPatch, applyPatch } from 'diff'
import { isBuiltin } from 'node:module'
import { isDeepStrictEqual } from 'node:util'
import { local } from './scan/acquire.js'
import { analyze } from './scan/analyze.js'
import { policy } from './closed.js'
import { expectedObservation } from './profile.js'
import { digest } from './manifest.js'
import { Blocked } from './runner.js'

const lockPath = 'package-lock.json'
const readme = 'README.md'
const target = {
  node: expectedObservation.node.slice(1),
  npm: expectedObservation.npm,
  os: process.platform,
  arch: process.arch,
}
function requireClosed(ok) {
  if (!ok) throw new Blocked('lifecycle_unsupported')
}

// Only numeric constants and a single bare package name can vary in this program.
function reviewedService(source) {
  const dependency = /^import '([a-z][a-z0-9-]{0,63})'\n/.exec(source)
  const status = /^const healthStatus = ([2-5]\d\d)$/m.exec(source)?.[1]
  requireClosed(status && (!dependency || !isBuiltin(dependency[1])))
  requireClosed(
    source ===
      (dependency?.[0] ?? '') +
        `import { createServer } from 'node:http'
const port = Number(process.env.PORT || 3210)
const healthStatus = ${status}
const app = createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json')
  if (req.method !== 'GET' || req.url !== '/health') {
    res.writeHead(404).end(JSON.stringify({ error: 'not found' }))
    return
  }
  res.writeHead(healthStatus).end(JSON.stringify({ ok: healthStatus === 200 }))
})
app.listen(port, '127.0.0.1', () => console.log('Listening on', app.address().port))
`,
  )
  return dependency?.[1]
}

// M2 extracts individual commands. Verification additionally needs a complete,
// closed command block so omitted shell instructions cannot change the replay.
function reviewInstructions(text, lines, contract) {
  const tokens = new MarkdownIt('commonmark').parse(text, {})
  const blocks = tokens.filter((t) => ['code_block', 'fence'].includes(t.type))
  const [block] = blocks
  const [install, start] = contract.commands
  requireClosed(
    blocks.length === 1 &&
      block.type === 'fence' &&
      /^(?:sh|bash|shell)?$/.test(block.info.trim()) &&
      lines[block.map[1] - 1]?.trim() === block.markup &&
      install.line === block.map[0] + 2 &&
      start.line === install.line + 1 &&
      block.content === 'npm ci\n' + lines[start.line - 1] + '\n',
  )
  const endpoint = 'GET http://127.0.0.1:3210/health'
  const health = lines[contract.line - 1]
  requireClosed(
    health?.includes('`' + endpoint + '`') &&
      tokens.some(
        (t) =>
          t.type === 'inline' &&
          t.map[0] === contract.line - 1 &&
          t.map[1] === contract.line &&
          t.content === health.trim(),
      ),
  )
  for (const token of tokens) {
    if (token.type !== 'inline') continue
    for (const child of token.children) {
      if (child.type === 'code_inline')
        requireClosed(
          child.content === endpoint || child.content === policy.contract.body,
        )
    }
    requireClosed(
      !/(?:^|\n)\s*(?:\$\s*|export\s+|[A-Za-z_]\w*=)/.test(token.content),
    )
  }
}

function validatedPatch(original, corrected, path) {
  const before = original[path] ?? ''
  const after = corrected[path]
  const patch = createTwoFilesPatch(
    Object.hasOwn(original, path) ? 'a/' + path : '/dev/null',
    'b/' + path,
    before,
    after,
    undefined,
    undefined,
    { context: 1 },
  ).replace(/^=+\n/, '')
  const applied = applyPatch(before, patch, {
    fuzzFactor: 0,
    autoConvertLineEndings: false,
  })
  if (
    typeof applied !== 'string' ||
    !Buffer.from(applied).equals(Buffer.from(after)) ||
    !isDeepStrictEqual({ ...original, [path]: applied }, corrected)
  )
    throw new Blocked('patch_invalid')
  return patch
}

export function prepare(directory, report) {
  const { files, source } = local(directory, true)
  const original = Object.fromEntries(files)
  requireClosed(
    !source.omissions.length &&
      source.paths.every(
        (p) =>
          [readme, lockPath, 'package.json', 'app.mjs'].includes(p) &&
          typeof original[p] === 'string' &&
          original[p].length < 4096,
      ),
  )
  const { contract, findings } = analyze({ files, source }, target)
  Object.assign(report, {
    source,
    target,
    contract,
    findings,
    coverage: findings.some((f) => f.confidence === 'uncertain')
      ? 'incomplete'
      : 'complete',
    highestSeverity: findings.some((f) => f.severity === 'blocker')
      ? 'blocker'
      : findings.length
        ? 'warning'
        : 'none',
  })
  const pkg = JSON.parse(original['package.json'] ?? 'null')
  if (
    [
      'dependencies',
      'devDependencies',
      'peerDependencies',
      'optionalDependencies',
      'bundledDependencies',
      'bundleDependencies',
      'overrides',
    ].some((key) => Object.keys(pkg?.[key] ?? {}).length)
  )
    throw new Blocked('dependency_ineligible')
  const dependency = reviewedService(original['app.mjs'])
  const codes = findings.map((f) => f.code)
  requireClosed(
    report.coverage === 'complete' &&
      codes.every((c) =>
        [
          'lock_missing',
          'script_missing',
          'undeclared_dependency',
          'health_mismatch',
        ].includes(c),
      ),
  )
  requireClosed(pkg && typeof pkg === 'object')
  const root = { name: pkg.name, version: pkg.version }
  requireClosed(
    typeof pkg.name === 'string' &&
      /^[a-z][a-z0-9-]{0,63}$/.test(pkg.name) &&
      typeof pkg.version === 'string' &&
      /^\d+\.\d+\.\d+$/.test(pkg.version) &&
      isDeepStrictEqual(pkg, {
        ...root,
        private: true,
        scripts: { start: 'node app.mjs' },
      }),
  )
  const lock = {
    ...root,
    lockfileVersion: 3,
    requires: true,
    packages: { '': root },
  }
  const absent = !files.has(lockPath)
  requireClosed(
    absent === codes.includes('lock_missing') &&
      (absent || isDeepStrictEqual(JSON.parse(original[lockPath]), lock)),
  )
  const [install, start] = contract.commands
  const text = original[readme]
  const newline = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(newline)
  const stale = codes.includes('script_missing')
  requireClosed(
    contract.directory === '.' &&
      contract.commands.length === 2 &&
      install.name === 'ci' &&
      lines[install.line - 1] === 'npm ci' &&
      /^[a-z][a-z0-9-]{0,30}$/.test(start.name) &&
      lines[start.line - 1] ===
        (stale ? 'npm run ' + start.name : 'npm start') &&
      contract.path === '/health' &&
      contract.port === 3210 &&
      contract.status === 200 &&
      isDeepStrictEqual(contract.expected, { ok: true }) &&
      Boolean(dependency) === codes.includes('undeclared_dependency') &&
      [absent, stale, dependency].filter(Boolean).length <= 1,
  )
  reviewInstructions(text, lines, contract)
  const baseline = {
    variant: 'baseline',
    sourceDigest: source.digest,
    files: original,
    contract: policy.contract,
    install: policy.install,
    start: stale
      ? [policy.start[0], 'run', start.name, '--offline']
      : policy.start,
    failure: stale
      ? 'script_missing'
      : dependency
        ? 'undeclared_dependency'
        : null,
  }
  if (!absent && !stale) return { baseline }
  const corrected = { ...original }
  let generation
  if (stale) {
    lines[start.line - 1] = 'npm start'
    corrected[readme] = lines.join(newline)
  } else {
    const bytes = JSON.stringify(lock, null, 2) + '\n'
    generation = {
      ...baseline,
      variant: 'generate',
      install: [
        policy.install[0],
        'install',
        '--package-lock-only',
        '--ignore-scripts',
        '--offline',
        '--no-audit',
        '--no-fund',
      ],
      lock: bytes,
      start: null,
    }
    corrected[lockPath] = bytes
  }
  const diff = validatedPatch(original, corrected, stale ? readme : lockPath)
  const checked = analyze(
    {
      files: new Map(Object.entries(corrected)),
      source: { ...source, paths: Object.keys(corrected) },
    },
    target,
  )
  requireClosed(
    checked.contract.launch === 'explicit' &&
      checked.findings.every((f) => f.code === 'health_mismatch'),
  )
  const candidate = {
    ...baseline,
    variant: 'candidate',
    files: corrected,
    start: policy.start,
    failure: null,
    patchDigest: digest(diff),
  }
  return { baseline, generation, candidate, diff }
}
