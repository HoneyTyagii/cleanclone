import fs from 'node:fs'
import { resolve, sep } from 'node:path'
import { createHash } from 'node:crypto'
import { createGunzip } from 'node:zlib'
import { pipeline } from 'node:stream/promises'
import tar from 'tar-stream'

const MiB = 1024 ** 2
const maxFile = 5 * MiB
const decode = (bytes) => new TextDecoder('utf8', { fatal: true }).decode(bytes)
export class IntakeError extends Error {}
function reject(reason = 'unsafe_snapshot') {
  throw new IntakeError(reason)
}
export const github =
  /^https:\/\/github\.com\/([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9_.-]{1,100})\/?$/
const excluded =
  /^(?:\.git|\.svn|\.hg|node_modules|reports|\.cleanclone|\.ssh|\.aws|\.npmrc|\.netrc|\.git-credentials|id_rsa|id_ed25519|credentials(?:\.json)?|.*\.(?:key|pem|p12)|\.env(?!\.example$).*)$/i

export function excludedPath(path) {
  return path.split('/').some((p) => excluded.test(p))
}

function collect() {
  const files = new Map(),
    seen = new Set(),
    omissions = new Set()
  let bytes = 0,
    count = 0
  function admit(path, size) {
    if (++count > 5000 || size > maxFile || (bytes += size) > 100 * MiB)
      reject('snapshot_limit')
    const parts = path.split('/')
    if (
      path.length > 1024 ||
      parts.length > 64 ||
      parts.some((p) => !p || p === '.' || p === '..') ||
      /[\\:\p{Cc}\p{Cf}\uFFFD]/u.test(path) ||
      path !== path.normalize() ||
      seen.has(path)
    )
      reject()
    seen.add(path)
    if (!excludedPath(path)) return true
    omissions.add(parts.includes('.npmrc') ? 'npm_config' : 'excluded_inputs')
    return false
  }
  function finish(sha = null) {
    const hash = createHash('sha256')
    const texts = new Map()
    for (const path of [...files.keys()].sort()) {
      const { data, mode } = files.get(path)
      hash
        .update(Buffer.byteLength(path) + ':')
        .update(path)
        .update(mode & 0o111 ? 'x' : '-')
      hash.update(data.length + ':').update(data)
      if (
        /\.(?:js|mjs|cjs|json|md|example)$|(?:^|\/)(?:\.nvmrc|\.node-version|README)$/i.test(
          path,
        )
      ) {
        try {
          texts.set(path, decode(data))
        } catch {
          reject('invalid_encoding')
        }
      } else texts.set(path, null)
    }
    return {
      files: texts,
      source: {
        kind: sha ? 'github' : 'local',
        sha,
        directory: '.',
        digest: 'sha256:' + hash.digest('hex'),
        paths: [...texts.keys()],
        omissions: [...omissions].sort(),
      },
    }
  }
  return { admit, files, finish }
}

export function local(directory, closed = false) {
  const root = resolve(directory)
  if (fs.realpathSync(root) !== root) reject()
  const snapshot = collect()
  const { O_RDONLY, O_DIRECTORY, O_NOFOLLOW, O_NONBLOCK } = fs.constants
  const identities = new Map()
  let rootIdentity
  const flags = O_RDONLY | O_NOFOLLOW | O_NONBLOCK
  // O_NOFOLLOW only protects the final component of each open. Start at
  // the filesystem root and resolve each child through its pinned parent.
  function openRoot() {
    let fd = fs.openSync('/', flags | O_DIRECTORY)
    try {
      for (const part of root.split(sep).filter(Boolean)) {
        const parent = fd
        fd = fs.openSync(
          '/proc/self/fd/' + parent + sep + part,
          flags | O_DIRECTORY,
        )
        fs.closeSync(parent)
      }
      return fd
    } catch {
      fs.closeSync(fd)
      reject('snapshot_changed')
    }
  }
  function read(path, name, directory, recheck = false) {
    const fd = name
      ? fs.openSync(path, flags | (directory ? O_DIRECTORY : 0))
      : openRoot()
    try {
      const before = fs.fstatSync(fd, { bigint: true })
      const identity = [
        before.dev,
        before.ino,
        before.ctimeNs,
        before.size,
        before.mode,
      ].join(':')
      if (!name && !recheck) rootIdentity = before
      if (recheck) {
        if (identities.get(name) !== identity) reject('snapshot_changed')
        identities.delete(name)
        if (!directory) return
      } else identities.set(name, identity)
      if (directory) {
        // Pin the parent inode while opening children, even if renamed concurrently.
        const base = '/proc/self/fd/' + fd
        const dir = fs.opendirSync(base)
        try {
          for (let entry; (entry = dir.readSync());) {
            const child = name ? name + '/' + entry.name : entry.name
            if (closed && (entry.isDirectory() || excludedPath(child))) reject()
            if (recheck ? excludedPath(child) : !snapshot.admit(child, 0))
              continue
            if (!entry.isFile() && !entry.isDirectory()) reject()
            read(base + sep + entry.name, child, entry.isDirectory(), recheck)
          }
        } finally {
          dir.closeSync()
        }
      } else {
        if (!before.isFile() || before.nlink !== 1n) reject()
        const size = Number(before.size)
        if (size > maxFile || (total += size) > 100 * MiB)
          reject('snapshot_limit')
        if (closed && (size > 4096 || before.mode & 0o111n)) reject()
        const data = Buffer.alloc(size)
        let offset = 0
        while (offset < size) {
          const n = fs.readSync(fd, data, offset, size - offset)
          if (!n) reject('snapshot_changed')
          offset += n
        }
        if (closed && data.subarray(0, 3).equals(Buffer.from([239, 187, 191])))
          reject()
        snapshot.files.set(name, { data, mode: Number(before.mode) })
      }
      if (fs.fstatSync(fd, { bigint: true }).ctimeNs !== before.ctimeNs)
        reject('snapshot_changed')
    } finally {
      fs.closeSync(fd)
    }
  }
  let total = 0
  read(null, '', true)
  // Reopen through pinned parents. An earlier file can change after its fd closed.
  try {
    read(null, '', true, true)
  } catch {
    reject('snapshot_changed')
  }
  // Detect a rename during the second walk as well.
  const fd = openRoot()
  try {
    const current = fs.fstatSync(fd, { bigint: true })
    if (
      current.dev !== rootIdentity.dev ||
      current.ino !== rootIdentity.ino ||
      current.ctimeNs !== rootIdentity.ctimeNs
    )
      reject('snapshot_changed')
  } finally {
    fs.closeSync(fd)
  }
  if (identities.size) reject('snapshot_changed')
  return snapshot.finish()
}

function bounded(limit) {
  return async function* (input) {
    let count = 0
    for await (const chunk of input) {
      if ((count += chunk.length) > limit) reject('snapshot_limit')
      yield chunk
    }
  }
}

export async function archive(body, sha) {
  const snapshot = collect()
  let root,
    entries = 0
  const regular = new Set(),
    parents = new Set()
  let expanded = 0,
    lastDataEnd = 0,
    trailingZeros = 0
  // tar-stream resumes parsing after zero headers. Index zero blocks in
  // a bounded bitmap and check only gaps outside actual file payloads.
  const zero = Buffer.alloc((100 * MiB) / 512)
  const empty = Buffer.alloc(512)
  async function* checkEnd(input) {
    let pending = Buffer.alloc(0)
    for await (const chunk of input) {
      const blocks = pending.length ? Buffer.concat([pending, chunk]) : chunk
      let offset = expanded - pending.length
      let start = 0
      while (start + 512 <= blocks.length) {
        if (blocks.subarray(start, start + 512).equals(empty))
          zero[offset / 512] = 1
        start += 512
        offset += 512
      }
      pending = blocks.subarray(start)
      expanded += chunk.length
      let i = chunk.length
      while (i && chunk[i - 1] === 0) i--
      trailingZeros = i ? chunk.length - i : trailingZeros + chunk.length
      yield chunk
    }
  }
  const extract = tar.extract()
  const parsed = pipeline(
    body,
    bounded(20 * MiB),
    createGunzip(),
    bounded(100 * MiB),
    checkEnd,
    extract,
  )
  parsed.catch(() => {})
  try {
    for await (const entry of extract) {
      const { name, type, size, mode } = entry.header
      if (
        ++entries > 5000 ||
        !['file', 'directory'].includes(type) ||
        !Number.isSafeInteger(size) ||
        size < 0
      )
        reject()
      const dataStart = entry.header.byteOffset
      if (
        !Number.isSafeInteger(dataStart) ||
        dataStart % 512 ||
        dataStart < lastDataEnd + 512 ||
        zero.subarray(lastDataEnd / 512, dataStart / 512).includes(1)
      )
        reject()
      lastDataEnd = dataStart + Math.ceil(size / 512) * 512
      const [prefix, ...parts] = name.split('/')
      root ??= prefix
      if (
        !/^[\w.-]+$/.test(prefix) ||
        ['.', '..'].includes(prefix) ||
        prefix !== root
      )
        reject()
      if (type === 'directory' && parts.at(-1) === '') parts.pop()
      if (type === 'directory' && size !== 0) reject()
      const path = parts.join('/')
      if (!parts.length && type === 'directory') {
        if (entries !== 1) reject()
        continue
      }
      const keep = snapshot.admit(path, size)
      let parent = ''
      for (const part of parts.slice(0, -1)) {
        parent = parent ? parent + '/' + part : part
        if (regular.has(parent)) reject()
        parents.add(parent)
      }
      if (type === 'file') {
        if (parents.has(path)) reject()
        regular.add(path)
      }
      const chunks = []
      for await (const chunk of entry) if (keep) chunks.push(chunk)
      if (keep && type === 'file')
        snapshot.files.set(path, { data: Buffer.concat(chunks), mode })
    }
    await parsed
    if (
      !entries ||
      !Number.isSafeInteger(lastDataEnd) ||
      expanded % 512 ||
      expanded - lastDataEnd < 1024 ||
      trailingZeros < expanded - lastDataEnd
    )
      reject('archive_incomplete')
    return snapshot.finish(sha)
  } finally {
    extract.destroy()
  }
}

export async function remote(url, ref, request = fetch, resolved = () => {}) {
  const match = github.exec(url)
  if (!match || /^\.+$/.test(match[2])) reject('invalid_arguments')
  const repo = match[1] + '/' + match[2].replace(/\.git$/, '')
  if (['', '.', '..'].includes(repo.split('/')[1])) reject('invalid_arguments')
  const api = 'https://api.github.com/repos/' + repo
  const signal = AbortSignal.timeout(30000)
  async function get(address, redirects = 0) {
    let response
    try {
      response = await request(address, {
        redirect: 'manual',
        credentials: 'omit',
        signal,
        headers: { 'user-agent': 'CleanClone-static' },
      })
    } catch (error) {
      const code = error.cause?.code ?? error.code
      if (
        error.name === 'TimeoutError' ||
        [
          'ETIMEDOUT',
          'UND_ERR_CONNECT_TIMEOUT',
          'UND_ERR_HEADERS_TIMEOUT',
        ].includes(code)
      )
        reject('scan_timeout')
      if (['ENOTFOUND', 'EAI_AGAIN'].includes(code)) {
        const failure = new IntakeError('acquisition_failed')
        failure.networkFailure = 'dns'
        throw failure
      }
      throw error
    }
    if (response.status === 200 && response.body) return response.body
    await response.body?.cancel()
    if ([403, 429].includes(response.status))
      reject('github_access_or_rate_limit')
    if (redirects && [301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location')
      if (!/^https:\/\/codeload\.github\.com\/[\w./-]+$/.test(location))
        reject('unsafe_redirect')
      const target = new URL(location)
      if (
        ![
          '/' + repo.toLowerCase() + '/legacy.tar.gz/' + sha,
          '/' + repo.toLowerCase() + '/tar.gz/' + sha,
        ].includes(target.pathname.toLowerCase())
      )
        reject('unsafe_redirect')
      return get(target.href, redirects - 1)
    }
    reject('github_download_failed')
  }
  async function json(address) {
    const chunks = []
    for await (const chunk of bounded(MiB)(await get(address)))
      chunks.push(chunk)
    return JSON.parse(decode(Buffer.concat(chunks)))
  }
  const revision = ref ?? (await json(api)).default_branch
  if (
    typeof revision !== 'string' ||
    !/^[\w.-][\w./-]{0,199}$/.test(revision) ||
    revision.split('/').some((p) => !p || p === '.' || p === '..')
  )
    reject('invalid_ref')
  const { sha } = await json(api + '/commits/' + encodeURIComponent(revision))
  if (typeof sha !== 'string' || !/^[a-f0-9]{40}$/.test(sha))
    reject('invalid_revision')
  if (/^[a-f0-9]{40}$/i.test(revision) && revision.toLowerCase() !== sha)
    reject('revision_mismatch')
  const source = {
    kind: 'github',
    repository: repo,
    sha,
    directory: '.',
    digest: null,
    paths: [],
    omissions: [],
  }
  resolved(source)
  try {
    const snapshot = await archive(await get(api + '/tarball/' + sha, 2), sha)
    snapshot.source.repository = repo
    return snapshot
  } catch (error) {
    const failure =
      error instanceof IntakeError
        ? error
        : new IntakeError('github_download_failed')
    failure.source = source
    throw failure
  }
}
