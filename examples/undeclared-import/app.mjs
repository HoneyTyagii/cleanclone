import 'cc-demo-absent-module'
import { createServer } from 'node:http'
const port = Number(process.env.PORT || 3210)
const healthStatus = 200
const app = createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json')
  if (req.method !== 'GET' || req.url !== '/health') {
    res.writeHead(404).end(JSON.stringify({ error: 'not found' }))
    return
  }
  res.writeHead(healthStatus).end(JSON.stringify({ ok: healthStatus === 200 }))
})
app.listen(port, '127.0.0.1', () => console.log('Listening on', app.address().port))
