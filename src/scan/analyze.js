import semver from 'semver'
import MarkdownIt from 'markdown-it'
import { isDeepStrictEqual } from 'node:util'
import { inspectSources } from './javascript.js'

const manifest = 'package.json'
const groups = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies',
]
const object = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)
const strings = (x) =>
  object(x) && Object.values(x).every((v) => typeof v === 'string')
const markdown = new MarkdownIt('commonmark')

// The strict GET assertion supplies the contract. Other prose may contradict
// it, but cannot supply a replacement status or authorize a different check.
const healthTopic = /\b(?:readiness|ready|health(?:check)?)\b/i
const statusTopic = /\b(?:statuses|responses?|codes?)\b/i
const diagnosticTopic =
  /\b(?:troubleshooting|errors?|debugging|diagnostics?)\b/i

const outcomeClaim =
  /\b(?:expect\w*|accept\w*|allow\w*|permit\w*|require\w*|reject\w*|valid|success\w*|pass\w*|ok|alternative\w*|either|instead|optional|counts?|works?|fine|treat)\b/i
const negative =
  /\b(?:not|never|no|avoid|reject\w*|fail\w*|forbidden|invalid|unacceptable|unexpected|instead of|\w+n['’]t)\b/i

function conflictsWithReadiness(sentence, section, path, expected) {
  const subject = healthTopic.test(sentence) || sentence.includes(path)
  const statuses =
    sentence.match(
      /\b[1-5](?:\d{2}|xx)\b(?!\s*(?:ms|milliseconds?|seconds?|users?|requests?|bytes?)\b)/gi,
    ) ?? []
  if (!statuses.length)
    return (
      subject &&
      /\b(?:never|not|avoid|\w+n['’]t)\b/i.test(sentence) &&
      /\b(?:use|check|expect|require|verify|probe)\b/i.test(sentence)
    )

  // An explicit other route can have its own expected errors. An alternative
  // check, even on another route, makes the primary task ambiguous.
  const alternative =
    /(?:^|\d)\s*or\b|\b(?:alternative\w*|instead|either)\b/i.test(sentence)
  if (!subject && !alternative && /(?:^|\s)\/[\w-]+/.test(sentence))
    return false
  const diagnostic =
    diagnosticTopic.test(section) ||
    /\b(?:if|when|retry|troubleshoot|logs?|indicates?|means|during startup)\b/i.test(
      sentence,
    )
  const assertion =
    alternative ||
    outcomeClaim.test(sentence) ||
    /\bnever\b/i.test(sentence) ||
    /\b(?:must|should)\s+(?:not\s+)?(?:return|send|respond|be)\b/i.test(
      sentence,
    )
  const scoped =
    subject ||
    healthTopic.test(section) ||
    statusTopic.test(section) ||
    /^\s*(?:an?\s+)?[1-5]\d{2}\b/i.test(sentence) ||
    /\b(?:http|status|responses?|returns?|respond\w*|sends?|forbidden)\b/i.test(
      sentence,
    )
  if (!scoped && !assertion) return false
  // A statement that makes the required status a failure contradicts the
  // contract even in a troubleshooting section.
  if (statuses.every((status) => Number(status) === expected))
    return (
      negative.test(sentence) || /\b(?:optional|error|wrong)\b/i.test(sentence)
    )

  if (diagnostic && !assertion) return false

  // Only a direct exclusion of a single other status agrees with the contract.
  // A negation elsewhere in the sentence cannot cancel a conflicting grant.
  const exclusion =
    /\b(?:never|do not|don't)\s+(?:expect|accept|allow|return)\s+(?:an?\s+|http\s+)?[1-5]\d{2}$/i
  const rejected =
    /\b[1-5]\d{2}(?:\s+response)?\s+(?:is|should|must)\s+(?:not\s+(?:be\s+)?(?:accept(?:ed|able)|valid|allowed|expected)|invalid|unacceptable)$/i
  return (
    statuses.length !== 1 ||
    !(exclusion.test(sentence.trim()) || rejected.test(sentence.trim()))
  )
}

function conflictingLine(tokens, assertionLine, path, expected) {
  let section = ''
  let listTopic = ''
  for (const [index, token] of tokens.entries()) {
    if (token.type !== 'inline') continue
    // Retain visible emphasis, link and inline code text across soft wraps.
    const text = token.children
      .map((child) => (child.type.endsWith('break') ? '\n' : child.content))
      .join('')
    if (tokens[index - 1]?.type === 'heading_open') section = text
    if (token.level === 1)
      listTopic = text.endsWith(':') && statusTopic.test(text) ? text : ''
    const start = token.map[0]
    const prose = text
      .split('\n')
      .filter((_, offset) => start + offset !== assertionLine)
      .join(' ')
    for (const sentence of prose.split(/[.!?;](?:\s+|$)/))
      if (
        conflictsWithReadiness(sentence, listTopic || section, path, expected)
      )
        return start + 1
  }
}

function instructions(ctx) {
  const { readme, doc, contract, issue } = ctx
  if (!readme)
    return issue(
      'readme_missing',
      'documentation',
      doc,
      null,
      'README absent or empty',
      'Document installation and startup.',
      true,
    )
  const lines = readme.split(/\r?\n/)
  const commands = contract.commands
  let prerequisites = false
  const tokens = markdown.parse(readme, {})
  for (const [index, token] of tokens.entries()) {
    if (token.type === 'heading_open')
      prerequisites =
        /^(?:(?:system|runtime|software) )?(?:requirements|prerequisites)\s*:?$/i.test(
          tokens[index + 1]?.content.trim(),
        )
    if (!token.map || !['fence', 'code_block', 'inline'].includes(token.type))
      continue
    if (token.type !== 'inline')
      for (let line = token.map[0]; line < token.map[1]; line++)
        ctx.codeLines.add(line)
    const start = token.map[0] + (token.type === 'fence' ? 1 : 0)
    for (const [i, raw] of token.content.split('\n').entries()) {
      const line = start + i + 1
      const text = raw.trim().replace(/^\$\s+/, '')
      if (text.startsWith('#')) continue
      // Only standalone declarations in prose fences belong to the runtime
      // pass. Shell examples and command arguments stay excluded.
      if (
        prerequisites &&
        token.type === 'fence' &&
        /^(?:text|plaintext|txt)?$/i.test(token.info.trim()) &&
        /^(?:node(?:\.js)?|npm)\s+(?:[<>~=^]+\s*)?v?\d/i.test(raw.trim())
      ) {
        ctx.codeLines.delete(line - 1)
        continue
      }
      const snippets =
        token.type === 'inline' && text.includes('`')
          ? [...text.matchAll(/`([^`]+)`/g)]
              .filter(
                (m) =>
                  !/(?:do not|don't|never|avoid)\s+(?:(?:use|run|using|running)\s+)?$/i.test(
                    text.slice(0, m.index),
                  ),
              )
              .map((m) => m[1])
          : [text]
      for (const command of snippets) {
        const m =
          /^npm\s+(ci|i|install|start|run(?:-script)?\s+([\w:.-]+))$/.exec(
            command,
          )
        if (/(?:^|[;&|]\s*)(?:cd|pushd|popd)(?:\s|$)/.test(command)) {
          contract.directory = null
          issue(
            'directory_ambiguous',
            'documentation',
            doc,
            line,
            'Setup changes the working directory',
            'Scan the directory containing the documented npm package.',
            true,
          )
        } else if (m)
          commands.push({
            name: m[2] ?? m[1],
            phase: m[2] || m[1] === 'start' ? 'launch' : 'install',
            line,
          })
        else if (
          /^(?:npm|pnpm|yarn|bun|cd|node|npx)\s/.test(command) ||
          /(?:&&|;)\s*npm\s/.test(command)
        )
          issue(
            'command_ambiguous',
            'documentation',
            doc,
            line,
            'Unsupported command or shell expression',
            'Document simple npm steps separately.',
            true,
          )
      }
    }
  }
  for (const phase of ['install', 'launch']) {
    const steps = commands.filter((c) => c.phase === phase)
    if (steps.length !== 1)
      issue(
        'steps_ambiguous',
        phase,
        doc,
        steps[0]?.line ?? 1,
        'Expected one documented ' + phase + ' step',
        'Identify the primary setup sequence.',
        true,
      )
  }
  if (
    commands[0]?.phase === 'launch' &&
    commands.some((c) => c.phase === 'install')
  )
    issue(
      'step_order',
      'documentation',
      doc,
      commands[0].line,
      'Launch precedes installation',
      'Confirm the setup order.',
      true,
    )
  // Match the entire assertion, never a status buried in arbitrary prose.
  // The compact GET form is also used by static-only projects.
  const health =
    /^(?:Check\s+)?(`?)GET http:\/\/(?:127\.0\.0\.1|localhost):(\d{1,5})(\/[\w./-]*)\1\.?\s+(?:Expect\s+)?HTTP (\d{3})\s+(?:(?:and|with)\s+(?:the JSON object\s+)?)?`(\{[^`]+\})`\.?$/
  const primary = lines.find((line) => health.test(line.trim()))
  const primaryPath = primary && health.exec(primary.trim())[3]
  for (const [i, line] of lines.entries()) {
    if (!/\bGET\s+/.test(line)) continue
    // A route-specific error example cannot replace the required GET.
    const errorRoute =
      /^\s*GET\s+(\/[\w./-]+)\s+returns?\s+HTTP [45]\d{2}\.?\s*$/i.exec(
        line,
      )?.[1]
    if (primaryPath && errorRoute && errorRoute !== primaryPath) continue
    const m = health.exec(line.trim())
    let expected
    if (m) {
      try {
        expected = JSON.parse(m[5])
      } catch {}
    }
    const conflict =
      m && !contract.path && conflictingLine(tokens, i, m[3], +m[4])
    if (
      contract.path ||
      !m ||
      conflict ||
      /\b(?:never|do not|don't|avoid)\s*$/i.test(lines[i - 1] ?? '') ||
      +m[2] < 1 ||
      +m[2] > 65535 ||
      !object(expected) ||
      !Object.entries(expected).every(
        ([k, v]) => /^\w{1,50}$/.test(k) && typeof v === 'boolean',
      )
    ) {
      delete contract.path
      issue(
        'health_ambiguous',
        'readiness',
        doc,
        conflict || i + 1,
        'Ambiguous GET expectation',
        'Specify one affirmative GET with a loopback URL, status and boolean JSON object.',
        true,
      )
      break
    }
    Object.assign(contract, {
      port: +m[2],
      path: m[3],
      status: +m[4],
      expected,
      line: i + 1,
    })
  }
}

function environment(ctx, pkg, target) {
  const { issue, files, readme, doc, contract } = ctx
  contract.requirements = []
  // A common witness must satisfy every declaration, including disjunctions.
  const constraints = { node: [], npm: [] }
  function compare(tool, range, path, line) {
    const valid =
      typeof range === 'string' &&
      range.trim() &&
      range.length < 200 &&
      semver.validRange(range)
    let result = 'unknown'
    if (valid && target[tool]) {
      const ranges = constraints[tool]
      if (!ranges.length) ranges.push(new semver.Range(target[tool]))
      ranges.push(new semver.Range(valid))
      const candidates = ranges.flatMap((r) =>
        r.set.map((set) =>
          semver.minVersion(set.map((c) => c.value).join(' ')),
        ),
      )
      result = candidates.some((v) => v && ranges.every((r) => r.test(v)))
        ? 'match'
        : 'conflict'
      if (result === 'conflict') ranges.pop()
    }
    contract.requirements.push({
      tool,
      path,
      line,
      range: valid || null,
      result,
    })
    if (result !== 'match')
      issue(
        tool + '_' + result,
        'environment',
        path,
        line,
        tool +
          ' target ' +
          (target[tool] ?? 'unknown') +
          ': ' +
          result +
          ' with ' +
          (valid || 'an unrecognized version') +
          ' against ' +
          constraints[tool].map((r) => r.raw).join(' and '),
        'Compare the target with the declared version range.',
        result === 'unknown',
      )
  }
  for (const tool of ['node', 'npm'])
    if (pkg.engines?.[tool] !== undefined)
      compare(tool, pkg.engines[tool], manifest, ctx.line(manifest, tool))
  if (pkg.packageManager !== undefined) {
    if (
      typeof pkg.packageManager === 'string' &&
      pkg.packageManager.startsWith('npm@')
    )
      compare(
        'npm',
        pkg.packageManager.slice(4),
        manifest,
        ctx.line(manifest, 'packageManager'),
      )
    else
      issue(
        'unsupported_manager',
        'install',
        manifest,
        ctx.line(manifest, 'packageManager'),
        'Non-npm package manager',
        'Review the documented toolchain.',
        true,
      )
  }
  for (const path of ['.nvmrc', '.node-version'])
    if (files.has(path)) compare('node', files.get(path).trim(), path, 1)
  // Collect the entire range before asking semver to interpret it. A
  // dangling comparator or alternative must never validate just the prefix.
  const term =
    /\s*(\|\||or\b|[<>~=^]+|-(?=\s)|v?\d+(?:\.(?:\d+|x|\*)){0,2}(?:-[\w-]+(?:\.[\w-]+)*)?(?:\+[\w-]+(?:\.[\w-]+)*)?|\*)/iy
  for (const [i, line] of readme.split('\n').entries()) {
    if (ctx.codeLines.has(i)) continue
    // Keep inline prerequisites such as `Node.js 24`, but ignore version
    // arguments inside example commands and hyphenated CLI options.
    const prose = line.replace(/`([^`]+)`/g, (span, text) =>
      /^(?:\$\s*|(?:node|npm|npx|nvm|docker|curl)\s+(?![<>~=^v\d]))/i.test(text)
        ? ' '
        : span,
    )
    for (const m of prose.matchAll(
      /(?<![\w./-])(node(?:\.js)?|npm)\s+(?=(?:[<>~=^]+\s*)?v?\d)/gi,
    )) {
      let end = m.index + m[0].length
      const tokens = []
      while (tokens.length < 200) {
        term.lastIndex = end
        const token = term.exec(prose)
        if (!token) break
        end = term.lastIndex
        tokens.push(/^or$/i.test(token[1]) ? '||' : token[1])
      }
      const tail = prose.slice(end)
      // npm's lockfileVersion numbers describe metadata, not the CLI.
      if (
        m[1].toLowerCase() === 'npm' &&
        /^(?:\s*(?:\/|,|and\b)\s*v?\d+)*[`*]*\s+(?:package-)?locks?(?:files?)?\b/i.test(
          tail,
        )
      )
        continue
      if (tokens.at(-1) === '||' && /^\s+(higher|newer|later)\b/i.test(tail)) {
        tokens.pop()
        tokens.unshift('>=')
      } else if (tail.startsWith('+')) tokens.unshift('>=')
      const incomplete =
        tokens.at(-1) === '||' ||
        tokens.length === 200 ||
        tokens.some((t, j) => t === '||' && tokens[j - 1] === '||')
      compare(
        m[1].toLowerCase().startsWith('node') ? 'node' : 'npm',
        incomplete ? null : tokens.join(' '),
        doc,
        i + 1,
      )
    }
  }
  for (const [key, value] of [
    ['os', target.os],
    ['cpu', target.arch],
  ]) {
    const list = pkg[key]
    if (
      Array.isArray(list) &&
      (list.includes('!' + value) ||
        (list.some((v) => typeof v === 'string' && !v.startsWith('!')) &&
          !list.includes(value)))
    )
      issue(
        'platform_conflict',
        'environment',
        manifest,
        ctx.line(manifest, key),
        'Target excluded by ' + key,
        'Use a supported platform.',
      )
  }
}

function locks(ctx, pkg) {
  const { files, issue, contract, json, line } = ctx
  const paths = ['npm-shrinkwrap.json', 'package-lock.json'].filter((p) =>
    files.has(p),
  )
  const installs = contract.commands.filter((c) => c.phase === 'install')
  const ci = installs.length === 1 && installs[0].name === 'ci'
  const severity = ci ? 'blocker' : 'warning'
  if (!paths.length) {
    issue(
      'lock_missing',
      'install',
      'package-lock.json',
      null,
      'Both npm lockfiles absent',
      'Review and explicitly approve lock generation before npm ci.',
      false,
      ci ? 'blocker' : 'warning',
    )
    return
  }
  if (paths.length > 1)
    issue(
      'competing_locks',
      'install',
      paths[0],
      1,
      'Shrinkwrap takes precedence',
      'Select one authoritative lock.',
      true,
    )
  const path = paths[0],
    lock = json(path)
  if (!lock) return
  if (![2, 3].includes(lock.lockfileVersion))
    return issue(
      'lock_unsupported',
      'install',
      path,
      line(path, 'lockfileVersion'),
      'Unknown or legacy lock format',
      'Review the npm version and lock format.',
      true,
    )
  if (lock.lockfileVersion === 2)
    issue(
      'lock_outdated',
      'install',
      path,
      line(path, 'lockfileVersion'),
      'Legacy v2 metadata',
      'Review migration to lockfile v3.',
      false,
      'warning',
    )
  const root = lock.packages?.['']
  if (!object(lock.packages) || !object(root))
    return issue(
      'lock_invalid',
      'install',
      path,
      1,
      'Missing root package metadata',
      'Repair the npm lock structure.',
      true,
    )
  for (const key of ['name', 'version', ...groups]) {
    const fallback = groups.includes(key) ? {} : undefined
    if (
      !isDeepStrictEqual(root[key] ?? fallback, pkg[key] ?? fallback) ||
      (!groups.includes(key) &&
        lock[key] !== undefined &&
        lock[key] !== pkg[key])
    )
      issue(
        'lock_inconsistent',
        'install',
        path,
        line(path, key),
        'Root ' + key + ' differs from package.json',
        'Reconcile manifest and lock metadata.',
        false,
        severity,
      )
  }
  for (const group of ['dependencies', 'devDependencies', 'peerDependencies'])
    for (const [name, range] of Object.entries(pkg[group] ?? {})) {
      if (Object.hasOwn(pkg.optionalDependencies ?? {}, name)) continue
      if (
        group === 'peerDependencies' &&
        pkg.peerDependenciesMeta?.[name]?.optional === true
      )
        continue
      const item = lock.packages['node_modules/' + name]
      if (
        !item ||
        (semver.validRange(range) && !semver.satisfies(item.version, range))
      )
        issue(
          'dependency_unlocked',
          'install',
          path,
          line(path, 'packages'),
          'Missing or incompatible locked version for ' + name,
          'Review the direct dependency and its locked version.',
          false,
          severity,
        )
    }
}

export function analyze({ files, source }, target) {
  const findings = [],
    contract = { commands: [], directory: '.' }
  const doc =
    [...files.keys()].find((p) => /^readme(?:\.md)?$/i.test(p)) ?? 'README.md'
  const readme = (files.get(doc) ?? '').replace(
    /<!--[\s\S]*?(?:-->|$)/g,
    (comment) => comment.replace(/[^\n]/g, ' '),
  )
  function issue(
    code,
    phase,
    path,
    line,
    evidence,
    action,
    uncertain = false,
    severity = 'blocker',
  ) {
    if (findings.length >= 500) throw Error('finding_limit')
    const inference = uncertain
      ? 'Manual review needed for ' + phase
      : severity === 'blocker'
        ? 'Expected setup blocker during ' + phase
        : 'Review recommended for ' + phase
    findings.push({
      code,
      phase,
      path,
      line,
      endLine: line,
      severity: uncertain ? 'warning' : severity,
      confidence: uncertain ? 'uncertain' : 'confirmed',
      evidence,
      inference,
      action,
    })
  }
  function line(path, key) {
    const index = files.get(path).indexOf(JSON.stringify(key))
    return index < 0 ? 1 : files.get(path).slice(0, index).split('\n').length
  }
  function json(path) {
    try {
      const data = JSON.parse(files.get(path))
      if (object(data)) return data
    } catch {}
    issue(
      'invalid_json',
      'metadata',
      path,
      1,
      'Malformed JSON or invalid root',
      'Supply a JSON object.',
      true,
    )
  }
  const ctx = {
    files,
    readme,
    doc,
    contract,
    issue,
    json,
    line,
    codeLines: new Set(),
    syntaxDetection:
      target.node && semver.subset(target.node, '^20.19.0 || >=22.7.0'),
  }
  instructions(ctx)
  if (!files.has(manifest)) {
    issue(
      'unsupported_project',
      'metadata',
      manifest,
      null,
      'Root package.json absent',
      'Select a standalone npm package directory.',
      true,
    )
    return { findings, contract }
  }
  const pkg = json(manifest)
  if (!pkg) return { findings, contract }
  if (
    pkg.workspaces ||
    source.paths.some((p) =>
      /(?:\/package\.json$|^binding\.gyp$|^\.gitmodules$|^pnpm-lock.yaml$|^yarn.lock$)/.test(
        p,
      ),
    )
  )
    issue(
      'unsupported_structure',
      'metadata',
      manifest,
      1,
      'Workspace, nested package, native build, submodule or alternate lock',
      'Review a standalone npm package.',
      true,
    )
  if (source.omissions.includes('npm_config'))
    issue(
      'excluded_config',
      'metadata',
      '.npmrc',
      null,
      'Project npm settings excluded',
      'Review configuration privately.',
      true,
    )
  if (
    groups.some(
      (k) =>
        object(pkg[k]) &&
        Object.keys(pkg[k]).some(
          (name) => !/^(?:@[\w.-]+\/)?[\w.-]+$/.test(name) || name.length > 214,
        ),
    ) ||
    [...groups, 'scripts'].some(
      (k) => pkg[k] !== undefined && !strings(pkg[k]),
    ) ||
    (pkg.engines !== undefined && !object(pkg.engines))
  ) {
    issue(
      'manifest_invalid',
      'metadata',
      manifest,
      1,
      'Invalid scripts, dependencies or engines',
      'Check manifest field types.',
      true,
    )
    return { findings, contract }
  }
  if (contract.directory === null) return { findings, contract }
  environment(ctx, pkg, target)
  locks(ctx, pkg)
  const scripts = pkg.scripts ?? {}
  const launches = contract.commands.filter((c) => c.phase === 'launch')
  const fallback = files.has('server.js') && !Object.hasOwn(scripts, 'start')
  const script = (name) =>
    Object.hasOwn(scripts, name)
      ? scripts[name]
      : name === 'start' && fallback
        ? 'node server.js'
        : null
  for (const c of launches)
    if (!script(c.name))
      issue(
        'script_missing',
        'launch',
        doc,
        c.line,
        'Undefined script ' + c.name,
        script('start')
          ? 'Check npm start against the intended service.'
          : 'Document a defined script.',
        launches.length > 1,
      )
  const requested = launches[0]?.name ?? 'start'
  const selected = script(requested) || script('start')
  contract.launch = !script(requested)
    ? 'missing'
    : requested === 'start' && fallback
      ? 'implicit_server'
      : 'explicit'
  if (!selected && launches.length === 1) return { findings, contract }
  const match = /^node\s+(?:\.\/)?([\w./-]+\.[cm]?js)$/.exec(selected ?? '')
  if (!match || match[1].startsWith('/') || match[1].split('/').includes('..'))
    issue(
      'unsupported_launch',
      'launch',
      manifest,
      line(manifest, 'scripts'),
      'No direct Node entry could be established',
      'Review the selected launch command.',
      true,
    )
  else {
    contract.entry = match[1]
    const declared = new Set(groups.flatMap((k) => Object.keys(pkg[k] ?? {})))
    inspectSources(ctx, match[1], declared, pkg)
  }
  return { findings, contract }
}
