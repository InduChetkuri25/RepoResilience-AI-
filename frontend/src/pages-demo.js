import { sourceCitations } from './source-citations.js'

const sessionKey = 'reporesilience-pages-demo-v1'
const initialUser = { id: 1, name: 'Public demo', demo: 1 }
let catalog
let queue = Promise.resolve()

async function demoData() {
  if (!catalog) {
    const response = await fetch(new URL('continuity.json', document.baseURI))
    if (!response.ok) throw new Error('Could not load the synthetic lab. Reload this page and try again.')
    catalog = await response.json()
  }
  return catalog
}

function problem(message, status = 422) {
  return Object.assign(new Error(message), { status })
}

async function hash(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
}

async function record(state, action, details) {
  const payload = JSON.stringify({ action, time: new Date().toISOString(), ...details })
  const previous = state.events.at(-1)?.digest || '0'.repeat(64)
  state.events.push({ id: state.events.length + 1, payload, previous, digest: await hash(previous + payload) })
}

function read() {
  return JSON.parse(sessionStorage.getItem(sessionKey) || 'null')
}

function save(state) {
  sessionStorage.setItem(sessionKey, JSON.stringify(state))
}

function credential(snapshot, name, kind) {
  return { maintainer: name, module: 'billing.py', kind, digest: snapshot.files.find(file => file.path === 'billing.py').digest }
}

async function route(path, options) {
  const url = new URL(path, 'https://app.invalid')
  const method = options.method || 'GET'
  if (url.pathname === '/auth/me') {
    if (!read()) throw problem('Open the public demo to continue.', 401)
    return initialUser
  }
  if (url.pathname === '/auth/logout' && method === 'POST') {
    sessionStorage.removeItem(sessionKey)
    return null
  }
  const data = await demoData()
  if (url.pathname === '/auth/demo' && method === 'POST') {
    const state = { revised: false, events: [], credentials: [
      credential(data.original, 'Maya Chen', 'Synthetic reference exercise'),
    ] }
    await record(state, 'Synthetic baseline verified', { commit: data.original.git_sha,
      maintainer: 'Maya Chen', checks: data.original.checks['half-up'].recovery })
    save(state)
    return initialUser
  }
  const state = read()
  if (!state) throw problem('Open the public demo to continue.', 401)
  const snapshot = state.revised ? data.revised : data.original
  const repository = { id: 1, name: 'Continuity Lab', demo: 1, git_sha: snapshot.git_sha, snapshot: snapshot.snapshot }
  const currentDigest = snapshot.files.find(file => file.path === 'billing.py').digest
  const credentials = state.credentials.map(item => ({
    ...item, status: item.digest === currentDigest ? 'Verified' : 'Review required',
  }))
  if (url.pathname === '/repositories') return [repository]
  if (url.pathname === '/repositories/1') return {
    ...repository, demo_revised: state.revised, files: snapshot.files, languages: snapshot.languages, credentials,
  }
  if (url.pathname === '/repositories/1/source') {
    const file = url.searchParams.get('path')
    if (!Object.hasOwn(snapshot.sources, file)) throw problem('Source file not found.', 404)
    return { path: file, source: snapshot.sources[file] }
  }
  if (url.pathname === '/repositories/1/search') return {
    citations: sourceCitations(snapshot.sources, url.searchParams.get('q') || ''),
  }
  if (url.pathname === '/evidence') {
    let verified = true
    let previous = '0'.repeat(64)
    const events = []
    for (const event of state.events) {
      verified &&= event.previous === previous && event.digest === await hash(previous + event.payload)
      previous = event.digest
      events.push({ ...event, ...JSON.parse(event.payload) })
    }
    return { verified, events }
  }
  if (method === 'POST' && url.pathname === '/repositories/1/blackout') {
    const maintainer = url.searchParams.get('maintainer')
    const verified = credentials.filter(item => item.status === 'Verified')
    if (!verified.some(item => item.maintainer === maintainer)) throw problem('Select a maintainer with verified evidence.')
    const result = { maintainer, gaps: verified.length === 1 ? ['billing.py'] : [], modules_evaluated: 1,
      snapshot: snapshot.snapshot, simulation: true }
    await record(state, 'Blackout simulated', result)
    save(state)
    return result
  }
  if (method === 'POST' && url.pathname === '/repositories/1/demo-revision') {
    if (!state.revised) {
      state.revised = true
      await record(state, 'Synthetic billing rule changed', {
        commit: data.revised.git_sha, previous_commit: data.original.git_sha, path: 'billing.py',
      })
      save(state)
    }
    return { commit: data.revised.git_sha }
  }
  if (method === 'POST' && url.pathname === '/repositories/1/recovery') {
    const form = JSON.parse(options.body)
    const name = form.maintainer.trim()
    if (name.length < 2 || name.toLowerCase() === 'maya chen') throw problem('Enter a distinct replacement maintainer name.')
    const results = snapshot.checks[form.repair]
    if (!results) throw problem('Select a rounding treatment.')
    const source_identified = form.path.trim() === 'billing.py'
    const passed = source_identified && results.recovery.every(check => check.passed)
    if (passed) {
      state.credentials = state.credentials.filter(item => item.maintainer !== name)
      state.credentials.push(credential(snapshot, name, 'Synthetic practical exercise'))
    }
    await record(state, 'Synthetic recovery assessed', { ...results, maintainer: name,
      commit: snapshot.git_sha, source_identified, passed })
    save(state)
    return { ...results, source_identified, passed }
  }
  throw problem('This action requires the private workspace server.', 404)
}

export function pagesApi(path, options) {
  const result = queue.then(() => route(path, options))
  queue = result.catch(() => {})
  return result
}
