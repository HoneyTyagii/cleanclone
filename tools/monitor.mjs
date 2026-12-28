import { status } from './status.mjs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { chromium } from 'playwright'
import { setTimeout as delay } from 'node:timers/promises'

class MonitorError extends Error {}

const origin = 'https://cleanclone.vercel.app/'
const approved =
  '40a28dcdeca56e4169b6a008a6a105e4ee5fdc768b1ed5e1725cae81653f464f'

export async function download(request = fetch, pause = delay) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const response = await request(origin, {
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
    }).catch(() => null)
    if (!response || response.status === 429 || response.status >= 500) {
      await response?.body?.cancel()
      if (attempt === 2)
        throw new MonitorError(
          'Availability failure. Check DNS, TLS and Vercel status.',
        )
      await pause(2000)
      continue
    }
    if (
      response.status !== 200 ||
      !/^text\/html(?:;|$)/i.test(response.headers.get('content-type'))
    ) {
      await response.body?.cancel()
      throw new MonitorError(
        `Unexpected HTTP ${response.status} or content type. Check the public alias and protection settings.`,
      )
    }
    const chunks = []
    let size = 0
    for await (const chunk of response.body) {
      size += chunk.length
      if (size > 1024 * 1024)
        throw new MonitorError(
          'Dashboard exceeds 1 MiB. Inspect the deployment.',
        )
      chunks.push(chunk)
    }
    const body = Buffer.concat(chunks)
    const digest = createHash('sha256').update(body).digest('hex')
    if (digest !== approved)
      throw new MonitorError(
        `Production drift. Expected ${approved}, received ${digest}. Check the approved deployment before rollback.`,
      )
    // Fetch already decoded the entity. Preserve document policies, including
    // CSP and disposition, without replaying transport state or cookies.
    const headers = new Headers(response.headers)
    for (const name of [
      'content-encoding',
      'content-length',
      'transfer-encoding',
      'connection',
      'set-cookie',
    ])
      headers.delete(name)
    return { body, headers: Object.fromEntries(headers) }
  }
}

async function guides(document) {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' })
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', () => errors.push('script error'))
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push('console error')
    })
    // Render the exact checksum-verified response, with no second fetch.
    let served = false
    await page.route('**/*', (route) => {
      if (!served && route.request().url() === origin) {
        served = true
        return route.fulfill(document)
      }
      errors.push('unexpected request')
      return route.abort()
    })
    await page.goto(origin)
    await page.context().setOffline(true)
    assert.ok(served && (await page.isVisible('#tour')))
    assert.equal(await page.locator('#fixture option').count(), 5)
    for (const [index, name, status, verdict] of [
      ['0', 'stale-script', 200, 'Verified · Repair verified'],
      ['4', 'bad-health', 503, 'Failed · Status mismatch'],
    ]) {
      await page.selectOption('#fixture', index)
      assert.equal(await page.innerText('h1'), name)
      await page.click('#tour')
      for (const title of [
        'Original baseline',
        'Proposed repair',
        'Repair run 1',
        'Repair run 2',
        'Final verdict',
      ]) {
        assert.ok(await page.isVisible('dialog[open] #guide'))
        assert.equal(await page.innerText('#guide'), title)
        const step = await page.innerText('dialog')
        if (title.startsWith('Repair run'))
          assert.ok(step.includes('HTTP ' + status))
        if (title === 'Final verdict') assert.ok(step.includes(verdict))
        await page.click('#next')
      }
      assert.equal(await page.isVisible('dialog'), false)
    }
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}

if (import.meta.main) {
  const document = await download().catch((error) => {
    status(
      error instanceof MonitorError
        ? error.message
        : 'Download interrupted. Inspect the network and response stream.',
    )
    throw error
  })
  status(`Public HTTPS 200. Approved SHA-256 ${approved}.`)
  try {
    await guides(document)
  } catch {
    status(
      'Browser validation failed. Inspect document headers, CSP, script errors and guided interactions.',
    )
    process.exitCode = 1
  }
  if (!process.exitCode)
    status(
      'Five choices present. Both offline guides passed, including two HTTP 200 and two HTTP 503 attempts.',
    )
}
