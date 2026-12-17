// Only these literal bytes have been reviewed. Never build the reference from a target.
const root = { name: 'cc-control', version: '1.0.0' }
export const files = Object.freeze({
  'package.json': JSON.stringify({
    ...root,
    scripts: { start: 'node server.cjs' },
  }),
  'package-lock.json': JSON.stringify({
    ...root,
    lockfileVersion: 3,
    requires: true,
    packages: { '': root },
  }),
  'server.cjs': `const http = require('node:http')
const server = http.createServer((req, res) => {
  if (req.url !== '/health') res.statusCode = 404
  res.end('{"ok":true}')
})
server.listen(3210, '127.0.0.1')
process.once('SIGTERM', () => server.close())
`,
})

export function matches(candidate, reference) {
  return (
    Object.keys(candidate).length === Object.keys(reference).length &&
    Object.entries(reference).every(
      ([key, value]) =>
        Object.hasOwn(candidate, key) && candidate[key] === value,
    )
  )
}

export const reviewedDigest =
  'sha256:b248fb6945acb073f4df9c617db6291acd9dd29466a362ef57a2eeb026dfed24'
export const policy = {
  id: 'closed-m1-v1',
  files,
  install: [
    '/opt/npm/bin/npm-cli.js',
    'ci',
    '--offline',
    '--no-audit',
    '--no-fund',
  ],
  start: ['/opt/npm/bin/npm-cli.js', 'start', '--offline'],
  release: [
    '/usr/bin/node',
    '-e',
    "require('node:fs').writeFileSync('/tmp/approved','',{flag:'wx'})",
  ],
  contract: {
    host: '127.0.0.1',
    port: 3210,
    path: '/health',
    status: 200,
    body: '{"ok":true}',
    samples: 3,
    minSpan: 1000,
    timeout: 15000,
  },
}
