import { excludedPath } from './acquire.js'
import { parse } from 'acorn'
import { ancestor } from 'acorn-walk'
import { isBuiltin } from 'node:module'
import { posix } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

const member = (node, name) =>
  node?.type === 'MemberExpression' &&
  !node.computed &&
  node.property.name === name
const literal = (node) => (node?.type === 'Literal' ? node.value : undefined)
const identifier = (node) =>
  node?.type === 'Identifier' ? node.name : undefined

function binds(ast, name) {
  return ast.body.some(
    (n) =>
      identifier(n.id) === name ||
      n.declarations?.some(
        (d) =>
          identifier(d.id) === name ||
          d.id.properties?.some((p) => identifier(p.value) === name),
      ) ||
      (n.type === 'ImportDeclaration' &&
        n.specifiers.some((s) => identifier(s.local) === name)),
  )
}

// Node 24 tries CommonJS first for ambiguous .js files. import() alone
// doesn't select ESM, but lexical declarations of wrapper names do.
const wrapper = new Set([
  'require',
  'exports',
  'module',
  '__filename',
  '__dirname',
])
function patternBinds(pattern, matches) {
  switch (pattern?.type) {
    case 'Identifier':
      return matches(pattern.name)
    case 'ObjectPattern':
      return pattern.properties.some((p) => patternBinds(p.value ?? p, matches))
    case 'ArrayPattern':
      return pattern.elements.some((p) => patternBinds(p, matches))
    case 'AssignmentPattern':
      return patternBinds(pattern.left, matches)
    case 'RestElement':
      return patternBinds(pattern.argument, matches)
    default:
      return false
  }
}
const wrapperBinding = (pattern) =>
  patternBinds(pattern, (name) => wrapper.has(name))

// Collect bindings before visiting uses, including declarations later in the
// same scope. A declaration in a sibling scope cannot supply a missing name.
function localBindings(ast) {
  const scopes = new WeakMap()
  function bind(scope, pattern) {
    if (!scopes.has(scope)) scopes.set(scope, new Set())
    patternBinds(pattern, (name) => {
      scopes.get(scope).add(name)
      return false
    })
  }
  function declaration(n, parents) {
    const scope = parents.at(-2)
    if (n.id) bind(scope.type.startsWith('Export') ? ast : scope, n.id)
  }
  function parameters(n) {
    if (n.id) bind(n, n.id)
    for (const param of n.params) bind(n, param)
  }
  ancestor(ast, {
    FunctionDeclaration(n, parents) {
      declaration(n, parents)
      parameters(n)
    },
    FunctionExpression: parameters,
    ArrowFunctionExpression: parameters,
    ClassDeclaration: declaration,
    ClassExpression(n) {
      if (n.id) bind(n, n.id)
    },
    CatchClause(n) {
      if (n.param) bind(n, n.param)
    },
    VariableDeclaration(n, parents) {
      let scope = parents.at(-2)
      if (n.kind === 'var') {
        const owner = parents.findLast(
          (p) => p.type.includes('Function') || p.type === 'StaticBlock',
        )
        scope = owner?.type === 'StaticBlock' ? owner : (owner?.body ?? ast)
      } else if (scope.type === 'SwitchCase') scope = parents.at(-3)
      if (scope.type === 'ExportNamedDeclaration') scope = ast
      for (const d of n.declarations) bind(scope, d.id)
    },
  })
  return (name, parents) => parents.some((p) => scopes.get(p)?.has(name))
}
function parseSource(files, path, type) {
  const read = (sourceType) =>
    parse(files.get(path), {
      ecmaVersion: 'latest',
      locations: true,
      sourceType,
      allowHashBang: true,
    })
  if (path.endsWith('.mjs')) return read('module')
  if (path.endsWith('.cjs')) type = 'commonjs'
  else {
    if (!path.endsWith('.js')) throw Error()
    // Nested packages are outside the standalone profile. Never infer
    // their format from the root package.
    for (let dir = posix.dirname(path); dir !== '.'; dir = posix.dirname(dir))
      if (files.has(dir + '/package.json')) throw Error()
  }
  if (type === 'module') return read('module')
  if (type !== undefined && type !== 'commonjs') throw Error()
  try {
    const ast = read('commonjs')
    if (
      !ast.body.some(
        (n) =>
          (n.type === 'ClassDeclaration' && wrapperBinding(n.id)) ||
          (n.type === 'VariableDeclaration' &&
            n.kind !== 'var' &&
            n.declarations.some((d) => wrapperBinding(d.id))),
      )
    )
      return ast
    throw Error()
  } catch (error) {
    if (type === 'commonjs') throw error
    return read('module')
  }
}

// JSON modules export only default. Accept literal attributes on static
// imports/re-exports and the corresponding literal dynamic import options.
function jsonImport(node) {
  if (node.type === 'CallExpression') return true
  const key = (p) => !p.computed && (identifier(p.key) ?? literal(p.key))
  let attrs = node.attributes
  if (node.type === 'ImportExpression') {
    const options = node.options?.properties
    if (options?.length !== 1 || key(options[0]) !== 'with') return false
    attrs = options[0].value.properties
  }
  return (
    attrs?.length === 1 &&
    key(attrs[0]) === 'type' &&
    literal(attrs[0].value) === 'json' &&
    !node.specifiers?.some((s) => {
      const name = s.type === 'ExportSpecifier' ? s.local : s.imported
      return name && (identifier(name) ?? literal(name)) !== 'default'
    })
  )
}

// A single imported HTTP factory, a rejecting guard and one unconditional response.
function response(ast, contract) {
  if (binds(ast, 'JSON') || binds(ast, 'Number') || binds(ast, 'process'))
    return
  const factories = ast.body
    .filter(
      (n) =>
        n.type === 'ImportDeclaration' &&
        ['http', 'node:http'].includes(n.source.value),
    )
    .flatMap((n) =>
      n.specifiers
        .filter((s) => s.imported?.name === 'createServer')
        .map((s) => s.local.name),
    )
  const declarations = ast.body
    .filter((n) => n.kind === 'const')
    .flatMap((n) => n.declarations)
  const servers = declarations.filter(
    (d) =>
      d.init?.type === 'CallExpression' &&
      factories.includes(identifier(d.init.callee)),
  )
  if (servers.length !== 1) return
  const server = servers[0]
  const handler = server.init.arguments[0]
  const [req, res] = handler?.params?.map(identifier) ?? []
  if (
    !req ||
    !res ||
    handler.params.length !== 2 ||
    [req, res].includes('JSON')
  )
    return
  const listeners = ast.body.filter(
    (n) =>
      member(n.expression?.callee, 'listen') &&
      identifier(n.expression.callee.object) === identifier(server.id),
  )
  if (listeners.length !== 1) return
  const listener = listeners[0].expression
  const host = listener.arguments[1]
  if (
    host &&
    !['FunctionExpression', 'ArrowFunctionExpression'].includes(host.type) &&
    !['localhost', '127.0.0.1', '0.0.0.0'].includes(literal(host))
  )
    return
  let port = listener.arguments[0]
  if (identifier(port))
    port = declarations.find(
      (d) => identifier(d.id) === port.name && d.start < listener.start,
    )?.init
  if (
    port?.type === 'CallExpression' &&
    identifier(port.callee) === 'Number' &&
    port.arguments.length === 1
  )
    port = port.arguments[0]
  if (
    ['||', '??'].includes(port?.operator) &&
    member(port.left, 'PORT') &&
    member(port.left.object, 'env') &&
    identifier(port.left.object.object) === 'process'
  )
    port = port.right
  if (
    !Number.isInteger(literal(port)) ||
    literal(port) < 1 ||
    literal(port) > 65535
  )
    return
  if (literal(port) !== contract.port)
    return {
      mismatch: true,
      port: literal(port),
      line: listener.loc.start.line,
    }
  const body = handler.body?.body
  if (!Array.isArray(body)) return
  const statements = body.filter(
    (n) =>
      !(
        member(n.expression?.callee, 'setHeader') &&
        identifier(n.expression.callee.object) === res
      ),
  )
  if (statements.length !== 2) return
  const [guard, send] = statements
  const check = (n, key, value) =>
    n?.operator === '!==' &&
    member(n.left, key) &&
    identifier(n.left.object) === req &&
    literal(n.right) === value
  if (
    guard.type !== 'IfStatement' ||
    guard.alternate ||
    guard.test.operator !== '||' ||
    !check(guard.test.left, 'method', 'GET') ||
    !check(guard.test.right, 'url', contract.path) ||
    guard.consequent.body?.at(-1)?.type !== 'ReturnStatement'
  )
    return
  const end = send.expression
  if (!member(end?.callee, 'end')) return
  const write = end.callee.object
  if (
    !member(write.callee, 'writeHead') ||
    identifier(write.callee.object) !== res
  )
    return
  const value = (n) =>
    n?.type === 'Identifier' && ![req, res].includes(n.name)
      ? literal(
          declarations.find(
            (d) => identifier(d.id) === n.name && d.start < server.start,
          )?.init,
        )
      : literal(n)
  const status = value(write.arguments[0])
  const stringify = end.arguments[0]
  if (
    !Number.isInteger(status) ||
    stringify?.arguments?.length !== 1 ||
    !member(stringify?.callee, 'stringify') ||
    identifier(stringify.callee.object) !== 'JSON'
  )
    return
  const obj = stringify.arguments[0]
  if (obj?.type !== 'ObjectExpression') return
  const entries = []
  for (const p of obj.properties) {
    if (p.computed || p.kind !== 'init') return
    const key = identifier(p.key) ?? literal(p.key)
    const v = p.value
    let result = value(v)
    if (
      v.operator === '===' &&
      value(v.left) !== undefined &&
      value(v.right) !== undefined
    )
      result = value(v.left) === value(v.right)
    if (typeof result !== 'boolean' || typeof key !== 'string') return
    entries.push([key, result])
  }
  return {
    status,
    // The serialized argument is not a possible GET response body here.
    body: [204, 205, 304].includes(status) ? null : Object.fromEntries(entries),
    line: send.loc.start.line,
  }
}

function property(node) {
  return node?.computed ? literal(node.property) : identifier(node?.property)
}
// Keep synthetic URL resolution inside the snapshot. Absolute machine
// paths and computed anchors have no portable repository-relative base.
function loaderBase(anchor, path, ast) {
  const meta = (n) =>
    member(n, 'url') &&
    n.object.type === 'MetaProperty' &&
    n.object.meta.name === 'import' &&
    n.object.property.name === 'meta'
  if (
    meta(anchor) ||
    (ast.sourceType === 'script' &&
      identifier(anchor) === '__filename' &&
      !binds(ast, '__filename'))
  )
    return posix.dirname(path)
  if (
    anchor?.type !== 'NewExpression' ||
    identifier(anchor.callee) !== 'URL' ||
    binds(ast, 'URL') ||
    !meta(anchor.arguments[1])
  )
    return
  const relative = literal(anchor.arguments[0])
  if (
    typeof relative !== 'string' ||
    !/^(?:\.{1,2}\/)?[\w./-]+$/.test(relative) ||
    relative.startsWith('/')
  )
    return
  const resolved = posix.join(posix.dirname(path), relative)
  if (
    resolved === '..' ||
    resolved.startsWith('../') ||
    /(?:^|\/)\.{1,2}$/.test(relative)
  )
    return
  return resolved.endsWith('/') ? resolved : posix.dirname(resolved)
}

export function inspectSources(
  ctx,
  entry,
  declared,
  { name: self, imports, type },
) {
  const { files, contract, issue } = ctx
  let entryAst,
    serializerChanged = false
  const queue = [entry],
    visited = new Set()
  // require(esm) is synchronous. Only static ESM edges propagate a
  // dependency's top-level await. Dynamic import returns a promise.
  const required = new Set()
  const dependencies = new Map()
  const asynchronous = new Map()
  const env = new Set(),
    undocumented = new Set()
  const examples = new Set(
    [
      ...((files.get('.env.example') ?? '') + '\n' + ctx.readme).matchAll(
        /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=/gm,
      ),
    ].map((m) => m[1]),
  )
  for (const m of ctx.readme.matchAll(/`([A-Z_][A-Z0-9_]*)`/g))
    examples.add(m[1])
  while (queue.length) {
    const path = queue.shift()
    if (visited.has(path)) continue
    visited.add(path)
    if (!files.has(path)) {
      issue(
        'entry_missing',
        'launch',
        path,
        null,
        'Entry file absent',
        'Check the launch path.',
        excludedPath(path),
      )
      continue
    }
    let ast
    try {
      ast = parseSource(files, path, type)
    } catch (err) {
      issue(
        'source_unparsed',
        'module',
        path,
        err.loc?.line ?? 1,
        'Unsupported source, syntax or module format',
        'Check the extension and package type against Node module syntax.',
        true,
      )
      continue
    }
    if (
      path.endsWith('.js') &&
      !type &&
      ast.sourceType === 'module' &&
      !ctx.syntaxDetection
    )
      issue(
        'unsupported_import',
        'module',
        path,
        1,
        'Target may not detect ES module syntax in an untyped .js file',
        'Set package type to module or use an .mjs extension.',
        true,
      )
    if (path === entry) entryAst = ast
    const bound = localBindings(ast)
    const loaders = new Map()
    const unbound = new Set([...wrapper].filter((name) => !binds(ast, name)))
    if (unbound.has('require') && ast.sourceType === 'script')
      loaders.set('require', posix.dirname(path))
    const factories = new Set()
    const jsonNames = new Set(['JSON'])
    function jsonObject(node) {
      return (
        jsonNames.has(identifier(node)) ||
        (property(node) === 'JSON' &&
          ['global', 'globalThis'].includes(identifier(node.object)))
      )
    }
    function serializer(node) {
      return (
        jsonObject(node) ||
        (property(node) === 'stringify' && jsonObject(node.object))
      )
    }

    const namespaces = new Set()
    for (const n of ast.body) {
      if (
        n.type === 'ImportDeclaration' &&
        ['node:module', 'module'].includes(n.source.value)
      )
        for (const spec of n.specifiers)
          if (!spec.imported) namespaces.add(spec.local.name)
          else if (spec.imported.name === 'createRequire')
            factories.add(spec.local.name)
    }
    const moduleCall = (n) =>
      n?.type === 'CallExpression' &&
      identifier(n.callee) === 'require' &&
      loaders.has('require') &&
      ['module', 'node:module'].includes(literal(n.arguments[0]))
    const factoryMember = (n) =>
      property(n) === 'createRequire' &&
      (namespaces.has(identifier(n.object)) || moduleCall(n.object))
    const factoryCall = (n) =>
      n?.type === 'CallExpression' &&
      (factories.has(identifier(n.callee)) || factoryMember(n.callee))
    const supported = new Set()
    const aliases = new Set()
    const isEnv = (n) =>
      (member(n, 'env') && identifier(n.object) === 'process') ||
      aliases.has(identifier(n))
    for (const statement of ast.body) {
      if (statement.type !== 'VariableDeclaration') continue
      for (const { id, init } of statement.declarations) {
        if (statement.kind !== 'const') {
          if (
            (moduleCall(init) &&
              id.properties?.some(
                (prop) => identifier(prop.key) === 'createRequire',
              )) ||
            factoryMember(init)
          )
            issue(
              'unsupported_import',
              'module',
              path,
              id.loc.start.line,
              'Mutable createRequire binding',
              'Review loader reassignment.',
              true,
            )
          continue
        }
        if (moduleCall(init)) {
          if (identifier(id)) namespaces.add(id.name)
          for (const prop of id.properties ?? [])
            if (
              identifier(prop.key) === 'createRequire' &&
              identifier(prop.value)
            )
              factories.add(prop.value.name)
        }
        if (!identifier(id)) continue
        if (jsonObject(init)) jsonNames.add(id.name)
        if (factoryMember(init) || factories.has(identifier(init)))
          factories.add(id.name)
        if (isEnv(init)) aliases.add(id.name)
        if (factoryCall(init)) {
          const base = loaderBase(init.arguments[0], path, ast)
          if (base !== undefined) {
            loaders.set(id.name, base)
            supported.add(init)
          }
        }
      }
    }
    function unreachable(parents) {
      return parents.some(
        (p) =>
          (p.type === 'LogicalExpression' &&
            p.operator === '&&' &&
            literal(p.left) === false &&
            parents.includes(p.right)) ||
          (p.type === 'IfStatement' &&
            literal(p.test) === false &&
            parents.includes(p.consequent)),
      )
    }
    function reference(node, spec, parents, directory = posix.dirname(path)) {
      if (unreachable(parents)) return
      const line = node.loc.start.line
      const uncertain = parents.some((p) =>
        /Function|TryStatement|IfStatement|ConditionalExpression|LogicalExpression|SwitchCase|Loop|WhileStatement|ForStatement/.test(
          p.type,
        ),
      )
      if (typeof spec !== 'string')
        return issue(
          'dynamic_import',
          'module',
          path,
          line,
          'Computed module reference',
          'Inspect possible runtime targets.',
          true,
        )
      if (isBuiltin(spec)) return
      if (spec.startsWith('#')) {
        const mapped = Object.hasOwn(imports ?? {}, spec) ? imports[spec] : null
        if (
          typeof mapped !== 'string' ||
          !mapped.startsWith('./') ||
          !files.has(posix.normalize(mapped))
        )
          return issue(
            'alias_unresolved',
            'module',
            path,
            line,
            'Package alias target unresolved',
            'Check package.json imports and target files.',
            true,
          )
        spec = mapped
        // Package import maps are rooted at the package directory.
        spec = './' + posix.relative(directory, mapped)
      }
      if (node.type !== 'CallExpression' && /^\.{1,2}\//.test(spec)) {
        try {
          spec = decodeURIComponent(spec.split(/[?#]/, 1)[0])
        } catch {
          return issue(
            'unsupported_import',
            'module',
            path,
            line,
            'Invalid module URL',
            'Check URL encoding.',
            true,
          )
        }
      }
      if (spec.startsWith('./') || spec.startsWith('../')) {
        const base = posix.join(directory, spec)
        const candidates = [base]
        if (node.type === 'CallExpression') {
          if (!spec.endsWith('/'))
            candidates.push(base + '.js', base + '.json', base + '.node')
          if (
            !candidates.some((file) => files.has(file)) &&
            files.has(posix.join(base, 'package.json'))
          )
            return issue(
              'unsupported_import',
              'module',
              path,
              line,
              'Package directory requires main resolution',
              'Review the package entry point.',
              true,
            )
          candidates.push(
            ...['index.js', 'index.json', 'index.node'].map((file) =>
              posix.join(base, file),
            ),
          )
        }
        const found = candidates.find((p) => files.has(p))
        if (!found)
          issue(
            'local_import_missing',
            'module',
            path,
            line,
            'Local module unresolved',
            'Check the relative path and extension.',
            uncertain ||
              base.startsWith('../') ||
              candidates.some(excludedPath),
          )
        else if (uncertain)
          issue(
            'conditional_import',
            'module',
            path,
            line,
            'Conditional local import',
            'Review reachability.',
            true,
          )
        else if (found.endsWith('.json')) {
          if (!jsonImport(node))
            issue(
              'unsupported_import',
              'module',
              path,
              line,
              'Missing or unsupported JSON import attributes or bindings',
              'Use the default JSON export with { type: "json" }.',
              true,
            )
          if (!visited.has(found)) {
            visited.add(found)
            try {
              JSON.parse(files.get(found))
            } catch {
              issue(
                'invalid_json',
                'module',
                found,
                1,
                'Malformed JSON module',
                'Correct the imported JSON syntax.',
                true,
              )
            }
          }
        } else {
          if (node.attributes?.length || node.options)
            issue(
              'unsupported_import',
              'module',
              path,
              line,
              'Unexpected import attributes for JavaScript',
              'Check the target file type and import attributes.',
              true,
            )
          if (node.type === 'CallExpression') required.add(found)
          else if (node.type !== 'ImportExpression') {
            if (!dependencies.has(path)) dependencies.set(path, new Set())
            dependencies.get(path).add(found)
          }
          queue.push(found)
        }
        return
      }
      const name = spec
        .split('/')
        .slice(0, spec.startsWith('@') ? 2 : 1)
        .join('/')
      if (!/^(?:@[\w.-]+\/)?[\w.-]+$/.test(name))
        return issue(
          'unsupported_import',
          'module',
          path,
          line,
          'Unsupported module specifier',
          'Review module resolution.',
          true,
        )
      if (name !== self && !declared.has(name))
        issue(
          'undeclared_dependency',
          'module',
          path,
          line,
          'Undeclared package ' + name,
          'Confirm the package identity and declare a reviewed version.',
          uncertain || node.type === 'ImportExpression',
        )
    }
    const from = (node, parents) => {
      if (node.source) reference(node, literal(node.source), parents)
    }
    function record(key, line, fallback, parent) {
      if (typeof key !== 'string' || !/^[A-Za-z_]\w{0,99}$/.test(key))
        return issue(
          'dynamic_environment',
          'environment',
          path,
          line,
          'Computed variable name',
          'Review environment requirements.',
          true,
        )
      env.add(key)
      if (
        key === 'PORT' &&
        fallback &&
        Number.isInteger(literal(parent?.right))
      )
        contract.defaultPort = literal(parent.right)
      if (!fallback && !examples.has(key) && !undocumented.has(key)) {
        undocumented.add(key)
        issue(
          'environment_undocumented',
          'environment',
          path,
          line,
          'Variable ' + key + ' lacks an example',
          'Document the name and whether it is required.',
          true,
        )
      }
    }
    function recordAwait(n, parents) {
      if (n.type === 'ForOfStatement' && !n.await) return
      if (!parents.some((p) => p.type.includes('Function')))
        asynchronous.set(path, n.loc.start.line)
    }
    ancestor(ast, {
      AwaitExpression: recordAwait,
      ForOfStatement: recordAwait,
      Identifier(n, parents) {
        if (
          !unbound.has(n.name) ||
          bound(n.name, parents) ||
          ast.sourceType !== 'module' ||
          parents.at(-2)?.operator === 'typeof' ||
          unreachable(parents)
        )
          return
        issue(
          'unsupported_import',
          'module',
          path,
          n.loc.start.line,
          'ES modules do not supply a ' + n.name + ' binding',
          'Check local bindings and use ES module equivalents or createRequire(import.meta.url).',
          true,
        )
      },
      ImportDeclaration: from,
      ExportNamedDeclaration: from,
      ExportAllDeclaration: from,
      ImportExpression: from,
      AssignmentExpression(n) {
        if (serializer(n.left)) serializerChanged = true
      },
      UpdateExpression(n) {
        if (serializer(n.argument)) serializerChanged = true
      },
      UnaryExpression(n) {
        if (n.operator === 'delete' && serializer(n.argument))
          serializerChanged = true
      },
      CallExpression(n, parents) {
        if (
          [
            'defineProperty',
            'defineProperties',
            'assign',
            'set',
            'deleteProperty',
          ].includes(property(n.callee)) &&
          jsonObject(n.arguments[0])
        )
          serializerChanged = true
        if (factoryCall(n) && !supported.has(n))
          issue(
            'unsupported_import',
            'module',
            path,
            n.loc.start.line,
            'Unresolved createRequire loader or base',
            'Review the loader binding and resolution directory.',
            true,
          )
        const base = loaders.get(identifier(n.callee))
        if (base !== undefined && !bound(n.callee.name, parents.slice(1)))
          reference(n, literal(n.arguments[0]), parents, base)
      },
      MemberExpression(n, parents) {
        if (!isEnv(n.object)) return
        const key = n.computed ? literal(n.property) : identifier(n.property)
        const line = n.loc.start.line
        const parent = parents.at(-2)
        record(
          key,
          line,
          ['||', '??'].includes(parent.operator) && parent.left === n,
          parent,
        )
      },
      VariableDeclarator(n) {
        if (!isEnv(n.init) || n.id.type !== 'ObjectPattern') return
        for (const prop of n.id.properties)
          record(
            !prop.computed ? identifier(prop.key) : undefined,
            prop.loc.start.line,
            prop.value?.type === 'AssignmentPattern',
          )
      },
    })
  }
  // Set iteration includes newly added dependencies and terminates on cycles.
  for (const path of required) {
    if (asynchronous.has(path))
      issue(
        'unsupported_import',
        'module',
        path,
        asynchronous.get(path),
        'A required module graph contains top-level await',
        'Use dynamic import for asynchronous ES modules.',
        true,
      )
    for (const dependency of dependencies.get(path) ?? [])
      required.add(dependency)
  }
  // Imported modules can also replace the global serializer.
  function checkResponse(path) {
    if (entryAst && contract.path) {
      const actual = !serializerChanged && response(entryAst, contract)
      if (!actual)
        issue(
          'health_unknown',
          'readiness',
          path,
          1,
          'Response cannot be traced statically',
          'Review the documented GET contract.',
          true,
        )
      else if (actual.mismatch)
        issue(
          'port_discrepancy',
          'environment',
          path,
          actual.line,
          'Listener port ' +
            actual.port +
            ' differs from README port ' +
            contract.port,
          'Check listener configuration against README line ' +
            contract.line +
            '.',
          true,
        )
      else if (
        actual.status !== contract.status ||
        !isDeepStrictEqual(actual.body, contract.expected)
      )
        issue(
          'health_mismatch',
          'readiness',
          path,
          actual.line,
          'HTTP ' +
            actual.status +
            ' or JSON conflicts with README line ' +
            contract.line,
          'Align the documented and implemented response.',
        )
    }
  }
  checkResponse(entry)
  contract.environment = [...env].sort()
}
