import scan from 'check:scan'
import doctor from 'check:doctor'
import verify from 'check:verify'
import findings from 'check:findings'
import { parseReport, maxBytes, checkPatch } from './data.js'
const validators = { scan, doctor, verify, findings }
const $ = (s) => document.querySelector(s)
let records, demo, names

const labels = [
  'Broken startup',
  'Healthy repository',
  'Missing lockfile',
  'Undeclared dependency',
  'Failed HTTP readiness',
]
const icons = {
  brand: 'M21 6 12 1 3 6v11l9 5 9-5 M21 11l-9-5-5 3v6l5 3 9-5 M12 11v2',
  check: 'M5 12l5 5L20 7',
  x: 'M6 6l12 12M18 6 6 18',
  down: 'M6 9l6 6 6-6',
  import: 'M12 16V3M6 9l6-6 6 6M4 15v5h16v-5',
  download: 'M12 3v13m-6-6 6 6 6-6M4 15v5h16v-5',
  theme: 'M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12Z',
  play: 'M7 4v16l13-8Z',
  file: 'M5 3h9l5 5v13H5ZM13 3v6h6M9 13h6M9 17h4',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  folder: 'M2 6h8l2 3h10v11H2ZM2 10h20',
  time: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  shield: 'M12 2 4 5v7q0 6 8 10 8-4 8-10V5ZM9 12l2 2 4-5',
  layers: 'M12 3 2 8l10 5 10-5ZM2 12l10 5 10-5M2 16l10 5 10-5',
  code: 'M7 7l-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  alert: 'M12 8v5m0 3v.1M12 3 2 21h20Z',
  grid: 'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z',
  dot: 'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  pulse: 'M2 12h5l3-8 4 16 3-8h5',
}
const icon = (k) =>
  '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' +
  icons[k] +
  '"/></svg>'
const esc = (v) =>
  String(v ?? '—')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const human = (v) =>
  esc(v)
    .replaceAll('_', ' ')
    .replace(/^./, (s) => s.toUpperCase())
const pill = (v, tone = '') =>
  '<span class="pill ' + tone + '">' + human(v) + '</span>'
const details = (title, body, open = false) =>
  '<details ' +
  (open ? 'open' : '') +
  '><summary>' +
  title +
  icon('down') +
  '</summary><div class="inside">' +
  body +
  '</div></details>'
const kv = (obj) =>
  '<dl>' +
  Object.entries(obj)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => '<dt>' + k + '</dt><dd>' + esc(v) + '</dd>')
    .join('') +
  '</dl>'
const tabs = ['Overview', 'Diagnostics', 'Repair diff', 'Verification']
let current = 0,
  imported,
  tab = 0,
  step = -1
const selected = () => (current < 0 ? imported : records[names[current]])
const get = () => ({ findings: [], runs: [], ...selected() })
const recorded = () => demo && current >= 0
const ok = (r) => r.exitCode === 0
const stage = (r, i) =>
  r.mode === 'doctor'
    ? 'Control ' + (i + 1)
    : !i
      ? 'Baseline'
      : r.runs[i].variant === 'generate'
        ? 'Lock generation'
        : r.candidate
          ? 'Repair run ' +
            r.runs.slice(0, i + 1).filter((a) => a.variant === 'candidate')
              .length
          : 'Repeat'
const state = (a) =>
  a.outcome ??
  a.error ??
  (a.samples?.length === 3 ? 'Samples recorded' : 'Incomplete')
const passed = (a) => ['ready', 'generated'].includes(a.outcome)
function illustration(success) {
  const layer = (y, n) =>
    `<g transform="translate(0 ${y})"><path d="M72 61l88-44 88 44v9l-88 45-88-45Z" fill="var(--side)" stroke="currentColor"/><path d="M72 61l88-44 88 44-88 45Z" fill="${n ? 'url(#face)' : 'var(--slice)'}" stroke="currentColor"/><path d="M160 106v9m-70-40 10 5m4 2 4 2" stroke="white"/></g>`
  return `<svg class="art" aria-hidden="true" viewBox="0 0 320 200"><defs><linearGradient id="face" x2="1" y2="1"><stop stop-color="#ae9bff"/><stop offset="1" stop-color="#5b42e9"/></linearGradient></defs><g stroke="currentColor" fill="none" opacity=".4">${Array.from({ length: 16 }, (_, i) => '<path d="M0 ' + i * 24 + 'l320-160M0 ' + (i * 24 - 160) + 'l320 160"/>').join('')}</g><path d="M22 105 160 36l138 69-138 70Z" fill="none" stroke="currentColor" stroke-dasharray="4 5"/>${layer(64)}${layer(35)}${layer(6, true)}<path d="${success ? 'M132 67l19 10 39-21' : 'M140 57l40 20m-40 0 40-20'}" stroke="white" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`
}
function timeline(r, expand = false) {
  if (!r.runs.length)
    return '<p>Execution evidence unavailable for this report.</p>'
  return (
    '<div class="flow">' +
    r.runs
      .map(
        (a, i) =>
          `<button data-run="${i}"><span class="circle ${passed(a) ? 'good' : a.outcome ? 'bad' : ''}">${icon(passed(a) ? 'check' : a.outcome ? 'x' : 'time')}</span><span><b>${stage(r, i)}</b><small>${human(state(a))}</small></span></button>`,
      )
      .join('<i>' + icon('arrow') + '</i>') +
    '</div>' +
    (expand
      ? r.runs
          .map((a, i) => {
            const responses = a.responses ?? []
            return details(
              stage(r, i) + ' · ' + human(state(a)),
              kv({
                'Node.js': a.node,
                npm: a.npm,
                'Planned install': r.plans?.[a.variant]?.install?.join(' '),
                'Planned launch': r.plans?.[a.variant]?.start?.join(' '),
                'Loopback only': a.loopbackOnly,
                Restricted: a.restricted,
                Mounts: a.mounts,
                Endpoint: r.contract?.path,
                'Expected HTTP': r.contract?.status,
                Install: a.install,
                Launch: a.launch ?? a.startExit,
                Probe: a.probe,
                'Listener owned': a.listener,
                Isolated: a.isolated,
                'Egress denied': a.egressDenied,
                'Workspace intact': a.intact,
                'Empty process tree': a.emptyTree,
                Cleanup: a.cleanup,
                CPU: a.limits?.cpu,
                'Memory (bytes)': a.limits?.memory,
                'PID limit': a.limits?.pids,
                'Samples (ms)': a.samples?.join(', '),
                Started: a.started,
                Finished: a.finished,
                Execution: a.executionDigest,
                Observed: a.observedDigest,
              }) +
                (responses.length
                  ? '<h3>HTTP responses · ' +
                    responses.length +
                    '</h3>' +
                    responses
                      .map(
                        (s) =>
                          '<code class="response">' +
                          esc(s.elapsed) +
                          ' ms · HTTP ' +
                          esc(s.status) +
                          ' · ' +
                          esc(JSON.stringify(s.body)) +
                          ' · ' +
                          (s.attributed === true
                            ? 'attributed'
                            : 'unattributed') +
                          '</code>',
                      )
                      .join('')
                  : ''),
              false,
            )
          })
          .join('')
      : '')
  )
}
function diff(r) {
  if (!r.candidate) return '<p>No proposed change in this report.</p>'
  const [before, after, hunk, ...lines] = r.candidate.diff.split('\n')
  const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(hunk)
  if (!m || lines.some((l) => l.startsWith('@@')))
    return '<pre>' + esc(r.candidate.diff) + '</pre>'
  const side = (added) => {
    let num = Number(m[added ? 2 : 1])
    return (
      '<div><h4>' +
      (added ? 'Proposed' : 'Original') +
      '</h4>' +
      lines
        .filter((l) => l && l[0] !== (added ? '-' : '+') && l[0] !== '\\')
        .map(
          (l) =>
            '<code class="' +
            (l[0] === '+' ? 'good' : l[0] === '-' ? 'bad' : '') +
            '"><em>' +
            num++ +
            '</em>' +
            esc(l) +
            '</code>',
        )
        .join('') +
      '</div>'
    )
  }
  return (
    '<div class="diff' +
    (before === '--- /dev/null' ? ' new-file' : '') +
    '"><strong>' +
    (before === '--- /dev/null' ? 'New file · ' : '') +
    icon('file') +
    esc(after.replace(/^\+\+\+ b\//, '')) +
    '</strong><div class="split">' +
    side(false) +
    side(true) +
    '</div>' +
    (lines.some((line) => line.startsWith('\\ No newline'))
      ? '<small>No newline at end of file · See unified patch for position</small>'
      : '') +
    '</div>'
  )
}
function diagnostics(r) {
  const filter = (key) =>
    '<select aria-label="' +
    key +
    '" id="' +
    key +
    '"><option value="">All ' +
    (key === 'severity'
      ? 'severities'
      : key === 'phase'
        ? 'phases'
        : 'confidence levels') +
    '</option>' +
    [...new Set(r.findings.map((f) => f[key]))]
      .map((v) => '<option value="' + esc(v) + '">' + human(v) + '</option>')
      .join('') +
    '</select>'
  return (
    '<div class="filters"><input id="search" type="search" placeholder="Search diagnostics" aria-label="Search diagnostics">' +
    ['severity', 'confidence', 'phase'].map(filter).join('') +
    '<button id="clear">Clear filters</button></div><div id="results" aria-live="polite"></div>'
  )
}
function filterResults() {
  const normalize = (text) =>
    text
      .toLowerCase()
      .replace(/[_\s]+/g, ' ')
      .trim()
  const query = normalize($('#search').value)
  const list = get().findings.filter(
    (f) =>
      ['severity', 'phase', 'confidence'].every(
        (k) => !$('#' + k).value || $('#' + k).value === f[k],
      ) && normalize(Object.values(f).join(' ')).includes(query),
  )
  const count =
    '<small>' +
    list.length +
    ' of ' +
    get().findings.length +
    ' diagnostics</small>'
  $('#results').innerHTML =
    count +
    (list
      .map((f) =>
        details(
          pill(f.severity, f.severity === 'blocker' ? 'bad' : 'warn') +
            ' ' +
            human(f.code) +
            ' ' +
            pill(f.confidence),
          kv({
            Location:
              f.path +
              (f.line
                ? ':' +
                  f.line +
                  (f.endLine && f.endLine !== f.line ? '–' + f.endLine : '')
                : ''),
            Phase: f.phase,
            Evidence: f.evidence,
            Inference: f.inference,
            'Next action': f.action,
          }),
          list.length === 1,
        ),
      )
      .join('') ||
      (get().findings.length
        ? '<p>No matching diagnostics.</p>'
        : '<p>No diagnostics reported.</p>'))
}
function section(title, ico, body, link) {
  return (
    '<section><div class="row"><h2>' +
    icon(ico) +
    title +
    '</h2>' +
    (link
      ? '<button class="link" data-tab="' +
        link +
        '">View ' +
        (link === 3 ? 'evidence' : 'details') +
        icon('arrow') +
        '</button>'
      : '') +
    '</div>' +
    body +
    '</section>'
  )
}
function draw() {
  const r = get(),
    a = r.runs.at(-1),
    f = r.findings[0]
  const title = recorded()
    ? names[current]
    : (r.source?.repository ??
      {
        doctor: 'Environment check',
        scan: 'Repository scan',
        verify: 'Local verification',
      }[r.mode])
  const historical =
    !recorded() && r.verdict === 'verified' && !r.approvalFormat
  const context = recorded()
    ? 'CleanClone checks repository setup instructions and tests approved fixes in two clean runs. <b>Recorded demo · No live execution</b>'
    : 'Reported evidence · Origin unverified · No live execution' +
      (historical
        ? '<br>Historical report. The original approval cannot be recomputed.'
        : '')
  const caption =
    r.mode !== 'verify'
      ? human(r.reason)
      : ({
          repair_verified: 'Repair verified in two clean runs.',
          unchanged_verified: 'Both clean runs passed without a repair.',
          manual_review_required:
            'The undeclared dependency needs manual review.',
          status_mismatch: 'The service returned an unexpected HTTP status.',
        }[r.reason] ?? human(r.reason))
  const meta = kv({
    'Report mode': r.mode,
    'Exit code': r.exitCode,
    Reason: r.reason,
    Coverage: r.coverage,
    Severity: r.highestSeverity,
    Files: r.source?.paths.length,
    Commit: r.source?.sha,
    Source: r.source?.digest,
    Patch: r.candidate?.patchDigest,
    Environment: r.environmentDigest,
    Execution: r.executionDigest,
    Image: r.image,
    Cleanup: r.cleanup,
    'Baseline plan': r.plans?.baseline?.executionDigest,
    'Generation plan': r.plans?.generate?.executionDigest,
    'Candidate plan': r.plans?.candidate?.executionDigest,
  })
  const description = recorded()
    ? 'Recorded demo'
    : current < 0
      ? 'Imported report'
      : 'Saved report'
  const staticInfo =
    r.mode === 'scan' && r.source
      ? section(
          'Static analysis',
          'folder',
          kv({
            Coverage: r.coverage,
            'Highest severity': r.highestSeverity,
            'Target Node.js': r.target.node,
            'Target npm': r.target.npm,
            'Runtime requirements':
              r.contract.requirements
                ?.map(
                  (req) =>
                    req.tool +
                    ' ' +
                    req.range +
                    ' · ' +
                    req.result +
                    ' (' +
                    req.path +
                    ':' +
                    req.line +
                    ')',
                )
                .join(' · ') || undefined,
            'Environment variables':
              r.contract.environment?.join(', ') || undefined,
            'Entry point': r.contract.entry,
            Launch: r.contract.launch,
            Endpoint: r.contract.path,
            'Expected HTTP': r.contract.status,
            'Expected JSON': JSON.stringify(r.contract.expected),
            Diagnostics: r.findings.length,
          }) +
            details(
              'Snapshot files',
              '<pre>' + esc(r.source.paths.join('\n')) + '</pre>',
            ) +
            (r.source.omissions.length
              ? details(
                  'Coverage gaps',
                  '<pre>' + esc(r.source.omissions.join('\n')) + '</pre>',
                )
              : ''),
          1,
        )
      : ''
  const overview =
    staticInfo +
    (!r.runs.length && !staticInfo
      ? section('Report summary', 'shield', meta)
      : '') +
    (r.runs.length
      ? section('Verification timeline', 'time', timeline(r), 3)
      : '') +
    (r.candidate ? section('Repair diff', 'code', diff(r), 2) : '') +
    (f
      ? section(
          'Original diagnosis',
          'alert',
          '<p>' + esc(f.evidence) + ' · ' + esc(f.path) + '</p>',
          1,
        )
      : '')
  $('#app').innerHTML =
    `<header><div class="brand">${icon('brand')}CleanClone</div><div class="tools"><button id="theme" aria-label="Toggle theme" aria-pressed="${document.body.classList.contains('light')}">${icon('theme')}</button><button id="import">${icon('import')}Import<span> JSON</span></button><input hidden type="file" id="file" accept=".json,application/json"><button class="primary" id="export" aria-expanded="false">${icon('download')}Export${icon('down')}</button><div id="menu" hidden><button data-file="json">Download JSON</button><button data-file="html">Standalone HTML</button></div></div></header>
 <div id="status" role="status" aria-live="polite"></div><div id="error" role="alert"></div><main>
 <div class="row bar"><div class="chooser">${icon('layers')}<span>${description}</span>${demo ? '<select id="fixture" aria-label="Choose recorded scenario">' + names.map((n, i) => '<option value="' + i + '" ' + (i === current ? 'selected' : '') + '>' + labels[i] + '</option>').join('') + (imported ? '<option value="-1" ' + (current < 0 ? 'selected' : '') + '>Imported report</option>' : '') + '</select>' : ' · Offline viewer'}</div>${recorded() ? '<button id="tour">' + icon('play') + 'Guided demo</button>' : ''}</div>
 <div class="context">${context}</div>
 <div class="hero"><div class="copy"><div class="title"><h1>${esc(title)}</h1>${pill(historical ? 'Verified (reported)' : r.verdict, ok(r) ? 'good' : r.exitCode === 1 ? 'bad' : 'warn')}</div><p>${caption}</p><div class="meta">${[
   r.source ? icon('folder') + r.source.paths.length + ' files' : '',
   a?.node ? 'Node.js ' + esc(a.node) : '',
   a?.npm ? 'npm ' + esc(a.npm) : '',
   r.worker?.host.rootless === true ? icon('shield') + 'Rootless Podman' : '',
   r.source?.digest
     ? '<code>' + esc(r.source.digest.slice(7, 15)) + '</code>'
     : '',
 ]
   .filter(Boolean)
   .map((v) => '<span>' + v + '</span>')
   .join('')}</div></div>${illustration(ok(r))}</div>
 <nav aria-label="Report sections">${tabs.map((v, i) => '<button data-tab="' + i + '" aria-pressed="' + (i === tab) + '">' + icon(['grid', 'alert', 'code', 'pulse'][i]) + v + (i === 1 ? '<small>' + r.findings.length + '</small>' : '') + '</button>').join('')}</nav>
 <article>${tab === 0 ? overview : tab === 1 ? diagnostics(r) : tab === 2 ? section('Repair diff', 'code', diff(r) + (r.candidate ? details('Unified patch', '<pre>' + esc(r.candidate.diff) + '</pre>') : '')) : section('Verification timeline', 'time', timeline(r, true))}</article>
 <aside>${details('Technical details', meta)}</aside><footer>${icon('shield')} Local viewer · ${recorded() ? 'Recorded results' : 'Reported results, origin unverified'} · No live execution</footer></main><dialog aria-labelledby="guide"></dialog>`
  if (tab === 1) filterResults()
}
function tour() {
  const r = get()
  const steps = [
    [
      'Original baseline',
      '<p>Running setup commands can execute code. Approval binds the exact source and environment before the isolated baseline runs.</p>' +
        human(state(r.runs[0])) +
        ' · ' +
        esc(r.findings[0]?.evidence ?? 'Healthy baseline'),
    ],
    ...(r.candidate
      ? [
          [
            'Proposed repair',
            '<p>Review and approve this exact patch before replay. The original checkout stays untouched.</p>' +
              diff(r),
          ],
        ]
      : []),
    ...r.runs
      .slice(1)
      .map((a, i) => [
        stage(r, i + 1),
        (a.variant === 'generate'
          ? 'Separate approval allowed offline lock generation. No service starts in this step, so no HTTP probe is needed. '
          : 'A fresh isolated workspace prevents leftovers from masking failures. Both runs use the same environment and need three matching HTTP responses spanning at least one second. ') +
          human(state(a)) +
          ' · ' +
          (a.responses
            ? a.responses.length +
              ' HTTP responses · HTTP ' +
              esc(a.responses.at(-1)?.status)
            : 'Probe skipped') +
          ' · Cleanup ' +
          esc(a.cleanup),
      ]),
    ['Final verdict', human(r.verdict) + ' · ' + human(r.reason)],
  ]
  if (r.runs[1]?.variant === 'generate')
    [steps[1], steps[2]] = [steps[2], steps[1]]
  const d = $('dialog')
  d.innerHTML =
    '<small>Recorded demo · ' +
    (step + 1) +
    ' / ' +
    steps.length +
    '</small><h2 id="guide">' +
    steps[step][0] +
    '</h2><div>' +
    steps[step][1] +
    '</div><div class="row"><button id="close">Close</button><button class="primary" id="next">' +
    (step === steps.length - 1 ? 'Finish' : 'Next') +
    '</button></div>'
  if (!d.open) d.showModal()
  $('#next').focus()
  $('#next').onclick = () => (++step === steps.length ? d.close() : tour())
  $('#close').onclick = () => d.close()
}
function download(type) {
  const r = get()
  const portable = { ...selected() }
  if (r.mode === 'doctor') delete portable.findings
  let body = JSON.stringify(portable, null, 2)
  if (type === 'html') {
    const copy = document.documentElement.cloneNode(true)
    copy.querySelector('#app').replaceChildren()
    copy.querySelector('noscript').textContent =
      r.mode + ' · ' + r.verdict + ' · exit ' + r.exitCode
    copy.querySelector('#data').textContent = JSON.stringify({
      records: { Report: portable },
      demo: false,
    }).replaceAll('<', '\\u003c')
    body = '<!doctype html>' + copy.outerHTML
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([body], {
      type: type === 'html' ? 'text/html' : 'application/json',
    }),
  )
  a.download = 'cleanclone.' + type
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 3000)
}
async function startViewer() {
  try {
    const embedded = JSON.parse($('#data').textContent)
    records = embedded.records
    demo = embedded.demo === true
    names = Object.keys(records)
    for (const name of names) {
      const report = parseReport(JSON.stringify(records[name]), validators)
      await checkPatch(report)
      records[name] = report
    }
    draw()
  } catch {
    $('#app').textContent =
      'Invalid or inconsistent report. Open a fresh export from a trusted source.'
    return
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button')
    const menu = $('#menu')
    if (b?.id === 'export') {
      menu.hidden = !menu.hidden
      b.setAttribute('aria-expanded', !menu.hidden)
      return
    }
    menu.hidden = true
    $('#export').setAttribute('aria-expanded', 'false')
    if (!b) return
    if (b.id === 'clear') {
      for (const field of document.querySelectorAll(
        '.filters input,.filters select',
      ))
        field.value = ''
      filterResults()
      $('#search').focus()
    }
    if (b.id === 'theme')
      b.setAttribute('aria-pressed', document.body.classList.toggle('light'))
    if (b.id === 'import') $('#file').click()
    if (b.id === 'tour') {
      step = 0
      tour()
    }
    if (b.dataset.file) {
      download(b.dataset.file)
      $('#export').focus()
    }
    if (b.dataset.tab) {
      tab = +b.dataset.tab
      draw()
      $('nav [aria-pressed=true]').focus({ preventScroll: true })
    }
    if (b.dataset.run) {
      tab = 3
      draw()
      const el = document.querySelectorAll('article details')[+b.dataset.run]
      el.open = true
      el.querySelector('summary').focus()
    }
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#menu').hidden) {
      $('#export').click()
      $('#export').focus()
    }
  })
  document.addEventListener('input', (e) => {
    if (e.target.closest('.filters')) filterResults()
  })
  document.addEventListener('change', async (e) => {
    if (e.target.id === 'fixture') {
      current = +e.target.value
      tab = 0
      draw()
      $('#fixture').focus()
    }
    if (e.target.id === 'file') {
      const file = e.target.files[0]
      if (!file || $('#import').disabled) return
      $('#error').textContent = ''
      $('#status').textContent = 'Reading and validating report…'
      $('#export').disabled = $('#import').disabled = true
      $('main').inert = true
      try {
        if (file.size > maxBytes) throw Error()
        const report = parseReport(
          new TextDecoder('utf8', { fatal: true }).decode(
            await file.arrayBuffer(),
          ),
          validators,
        )
        await checkPatch(report)

        imported = report
        current = -1
        tab = 0
        draw()
        $('#import').focus()
        $('#status').textContent = 'Imported locally. Origin unverified.'
      } catch (error) {
        $('main').inert = false
        $('#export').disabled = $('#import').disabled = false
        $('#status').textContent = ''
        $('#error').textContent =
          file.size > maxBytes
            ? 'Import failed. Maximum report size is 2 MiB.'
            : error instanceof SyntaxError || error instanceof TypeError
              ? 'Import failed. Check the UTF-8 JSON format.'
              : 'Import failed. Unsupported or inconsistent CleanClone v1 evidence.'
        e.target.value = ''
        $('#import').focus()
      }
    }
  })
}
startViewer()
