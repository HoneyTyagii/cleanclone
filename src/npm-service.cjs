// Synthetic service source copied into container tmpfs by the trusted probe.
const http = require('node:http')
const fs = require('node:fs')
const { spawnSync, spawn } = require('node:child_process')
const { channel } = require('node:diagnostics_channel')
let events = 0
channel('tracing:child_process.spawn:start').subscribe(() => events++)

function brief(phase) {
  const before = events
  const child = spawnSync(process.execPath, [
    '/opt/npm/bin/npm-cli.js',
    'run',
    'serve',
  ])
  fs.writeFileSync(
    phase,
    JSON.stringify({ exit: child.status, events: events - before }),
  )
}
// Check that the tracing subscription works for an asynchronous positive control.
const control = spawn(process.execPath, ['--version'], { stdio: 'ignore' })
control.on('exit', (code) =>
  fs.writeFileSync(
    'trace-control',
    JSON.stringify({ code, events: controlEvents }),
  ),
)
const controlEvents = events
brief('startup')
const server = http.createServer((req, res) => res.end('{"ok":true}'))
server.listen(0, '127.0.0.1', () => {
  fs.writeFileSync(
    'ready.tmp',
    JSON.stringify({ pid: process.pid, port: server.address().port }),
  )
  fs.renameSync('ready.tmp', 'ready')
})
process.once('SIGUSR2', () => brief('serving'))
process.once('SIGTERM', () => {
  brief('shutdown')
  server.close()
})
