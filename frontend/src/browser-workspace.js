import { indexZip } from './browser-archive.js'
import { localUser, lockVault, saveVault, sha256, unlockedState } from './browser-vault.js'
import { sourceCitations } from './source-citations.js'

let queue = Promise.resolve()

function error(message, status = 422) {
  return Object.assign(new Error(message), { status })
}

function summary({ files, sources, ...repository }) {
  return { ...repository, file_count: files.length }
}

async function appendEvent(state, action, repository) {
  const payload = JSON.stringify({ action, repository: repository.id, snapshot: repository.snapshot,
    files: repository.files.length, time: new Date().toISOString() })
  const previous = state.events.at(-1)?.digest || '0'.repeat(64)
  state.events.push({ id: state.events.length + 1, payload, previous, digest: await sha256(previous + payload) })
}

async function importRepository(state, archive, path, id) {
  const prior = state.repositories.find(repo => repo.id === id)
  if (id !== null && !prior) throw error('Repository not found in this workspace.', 404)
  const name = prior?.name ?? (path.searchParams.get('name') || '').trim()
  if (!name || name.length > 80) throw error('Enter a repository name up to 80 characters.')
  if (!prior) {
    if (state.repositories.length >= 10) throw error('This workspace already contains ten repositories.')
    if (state.repositories.some(repo => repo.name === name)) throw error('A repository with that name already exists.')
  }
  const snapshot = await indexZip(archive)
  const repository = { id: prior?.id ?? state.nextId, name, demo: 0, ...snapshot }
  const next = { ...state, events: [...state.events],
    repositories: prior ? state.repositories.map(repo => repo.id === id ? repository : repo)
      : [...state.repositories, repository],
    nextId: prior ? state.nextId : state.nextId + 1 }
  await appendEvent(next, prior ? 'Local snapshot updated' : 'Local snapshot indexed', repository)
  await saveVault(next)
  return summary(repository)
}

async function evidence(state) {
  let previous = '0'.repeat(64)
  let verified = true
  const events = []
  for (const event of state.events) {
    if (event.previous !== previous || event.digest !== await sha256(previous + event.payload)) verified = false
    previous = event.digest
    events.push({ ...event, ...JSON.parse(event.payload) })
  }
  return { verified, events }
}

async function route(path, { method = 'GET', body } = {}) {
  const state = unlockedState()
  if (!state) throw error('Unlock the local workspace first.', 401)
  const url = new URL(path, 'https://workspace.invalid')
  if (method === 'POST' && url.pathname === '/auth/logout') {
    lockVault()
    return null
  }
  if (method === 'GET' && url.pathname === '/auth/me') return localUser
  if (url.pathname === '/repositories') {
    if (method === 'POST') return importRepository(state, body, url, null)
    return state.repositories.map(summary)
  }
  if (method === 'GET' && url.pathname === '/evidence') return evidence(state)
  const match = url.pathname.match(/^\/repositories\/(\d+)(?:\/(source|search))?$/)
  const repository = match && state.repositories.find(repo => repo.id === Number(match[1]))
  if (!repository) throw error('Repository not found in this workspace.', 404)
  if (method === 'PUT' && !match[2]) return importRepository(state, body, url, repository.id)
  if (match[2] === 'source') {
    const file = url.searchParams.get('path')
    if (!Object.hasOwn(repository.sources, file)) throw error('Source file not found.', 404)
    return { path: file, source: repository.sources[file] }
  }
  if (match[2] === 'search') return {
    citations: sourceCitations(repository.sources, url.searchParams.get('q') || ''),
  }
  const languages = {}
  for (const file of repository.files) languages[file.language] = (languages[file.language] || 0) + 1
  return { ...summary(repository), files: repository.files, languages, credentials: [] }
}

export function localWorkspaceApi(path, options) {
  const result = queue.then(() => route(path, options))
  queue = result.catch(() => {})
  return result
}
