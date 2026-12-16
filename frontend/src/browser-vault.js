const databaseName = 'reporesilience-ai-local-workspace-v1'
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })
const authenticatedContext = encoder.encode(databaseName)
const maxVaultBytes = 24 * 1024 * 1024
let unlocked = null

async function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)
    request.onupgradeneeded = () => request.result.createObjectStore('vault')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Close other RepoResilience AI tabs and try again.'))
  })
}

async function read() {
  const database = await openDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const request = database.transaction('vault').objectStore('vault').get('current')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  } finally {
    database.close()
  }
}

async function write(value, expectedVersion) {
  const database = await openDatabase()
  try {
    await new Promise((resolve, reject) => {
      const tx = database.transaction('vault', 'readwrite')
      const store = tx.objectStore('vault')
      let conflict = false
      tx.oncomplete = resolve
      tx.onabort = () => reject(conflict
        ? new Error('The workspace changed in another tab. Lock and reopen it before trying again.')
        : tx.error || new Error('Chrome could not save the workspace.'))
      const request = store.get('current')
      request.onsuccess = () => {
        if (request.result?.version !== expectedVersion) {
          conflict = true
          tx.abort()
          return
        }
        store.put(value, 'current')
      }
    })
  } finally {
    database.close()
  }
}

async function derive(passphrase, salt) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' }, material,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

async function persist(state, current) {
  const plaintext = encoder.encode(JSON.stringify(state))
  if (plaintext.byteLength > maxVaultBytes) throw new Error('This local workspace exceeds Chrome’s 24 MiB workspace limit.')
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: authenticatedContext },
    current.key, plaintext)
  const version = (current.version ?? 0) + 1
  await write({ salt: current.salt, iv, ciphertext, version }, current.version)
  unlocked = { ...current, state, version }
}

export const localUser = { id: 'local', name: 'Local workspace', local: true }

export async function vaultExists() {
  return Boolean(await read())
}

export function unlockedState() {
  return unlocked?.state
}

export function lockVault() {
  unlocked = null
}

export async function openVault(passphrase, creating) {
  const stored = await read()
  if (creating && stored) throw new Error('A workspace already exists. Unlock it with its passphrase.')
  if (!creating && !stored) throw new Error('No workspace was found in this Chrome profile.')
  if (creating && passphrase.length < 12) throw new Error('Use a passphrase of at least 12 characters.')
  const salt = stored?.salt ?? crypto.getRandomValues(new Uint8Array(16))
  const key = await derive(passphrase, salt)
  if (creating) {
    await persist({ repositories: [], nextId: 1, events: [] }, { salt, key })
  } else {
    try {
      const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: stored.iv,
        additionalData: authenticatedContext }, key, stored.ciphertext)
      unlocked = { salt, key, version: stored.version, state: JSON.parse(decoder.decode(plaintext)) }
    } catch {
      throw new Error('Chrome could not unlock the workspace with that passphrase.')
    }
  }
  return localUser
}

export async function saveVault(next) {
  if (!unlocked) throw new Error('Unlock the local workspace first.')
  try {
    await persist(next, unlocked)
  } catch (error) {
    if (error.name === 'QuotaExceededError') throw new Error('Chrome ran out of storage. Free some space and try again.')
    throw error
  }
}

export async function sha256(value) {
  const bytes = typeof value === 'string' ? encoder.encode(value) : value
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('')
}
