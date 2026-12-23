import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import MarkdownIt from 'markdown-it'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const files = (dir) =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((d) => !d.isDirectory())
    .map((d) => path.join(d.parentPath, d.name))
    .sort()

// The examples tree at ede1241. Also check worktree bytes, modes and extra files.
assert.equal(
  git('rev-parse', 'HEAD:examples'),
  '679dc62f566a89af3a568cd3311d8bd749d10531',
)
const fixtures = files('examples')
assert.equal(fixtures.length, 19)
assert.deepEqual(
  fixtures,
  git('ls-tree', '-r', '--name-only', 'HEAD', 'examples').split('\n'),
)
for (const file of fixtures) {
  const stat = fs.lstatSync(file)
  assert.ok(stat.isFile() && !(stat.mode & 0o111), file)
  assert.equal(
    git('hash-object', '--no-filters', file),
    git('rev-parse', 'HEAD:' + file),
    file,
  )
}
for (const file of ['src', 'tools', 'tests'].flatMap(files)) {
  if (/\.[cm]?js$/.test(file)) execFileSync(process.execPath, ['--check', file])
}

const md = new MarkdownIt()
const docs = [
  'AGENTS.md',
  'README.md',
  'CHANGELOG.md',
  'THIRD_PARTY_NOTICES.md',
  ...files('docs').filter((f) => f.endsWith('.md') && f !== 'docs/evidence.md'),
]
const anchors = new Map()
const links = []
for (const file of docs) {
  const tokens = md.parse(fs.readFileSync(file, 'utf8'), {})
  const ids = new Set()
  anchors.set(file, ids)
  assert.ok(
    tokens.some((t) => t.type === 'heading_open' && t.tag === 'h1'),
    file,
  )
  for (const [i, token] of tokens.entries()) {
    if (token.type === 'heading_open') {
      const slug = tokens[i + 1].content
        .toLowerCase()
        .replace(/[^\p{L}\p{N}_ -]/gu, '')
        .replaceAll(' ', '-')
      ids.add(slug)
    }
    for (const child of token.children ?? []) {
      const target = child.attrGet('href') ?? child.attrGet('src')
      if (target && !/^https?:\/\//.test(target)) links.push([file, target])
    }
  }
}
for (const [file, link] of links) {
  const [relative, anchor] = decodeURIComponent(link).split('#')
  const target = relative ? path.join(path.dirname(file), relative) : file
  assert.ok(
    !target.startsWith('../') && fs.existsSync(target),
    file + ' -> ' + link,
  )
  if (anchor && target.endsWith('.md'))
    assert.ok(anchors.get(target)?.has(anchor), file + ' -> ' + link)
}
console.log(
  'Syntax, 19 original files, %d documents and %d local links checked.',
  docs.length,
  links.length,
)
