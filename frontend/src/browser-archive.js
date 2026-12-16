import { BlobReader, ZipReader } from '@zip.js/zip.js'
import { sha256 } from './browser-vault.js'

const MiB = 1024 * 1024
const sourceLimit = 4 * MiB
const fileLimit = 256 * 1024
const ignored = new Set(['node_modules', 'vendor', 'dist', 'build', '__pycache__'])
const languages = {
  py: 'Python', js: 'JavaScript', jsx: 'JavaScript', ts: 'TypeScript', tsx: 'TypeScript',
  java: 'Java', kt: 'Kotlin', go: 'Go', rs: 'Rust', rb: 'Ruby', cs: 'C#', php: 'PHP',
  sql: 'SQL', md: 'Markdown', json: 'Configuration', yaml: 'Configuration', yml: 'Configuration',
  toml: 'Configuration', txt: 'Text', css: 'CSS', html: 'HTML', sh: 'Shell',
}

function describe(source, extension) {
  const symbols = []
  const imports = new Set()
  for (const [index, line] of source.split('\n').entries()) {
    if (extension === 'py') {
      const symbol = line.match(/^\s*(?:(?:async\s+)?def|class)\s+([\w]+)/)
      if (symbol) symbols.push({ name: symbol[1], line: index + 1 })
      const imported = line.match(/^\s*(?:from\s+([\w.]+)\s+import\b|import\s+(.+))/)
      if (imported?.[1]) imports.add(imported[1])
      else if (imported?.[2]) {
        for (const item of imported[2].split(',')) {
          const name = item.trim().match(/^[\w.]+/)
          if (name) imports.add(name[0])
        }
      }
    } else if (['js', 'jsx', 'ts', 'tsx'].includes(extension)) {
      for (const match of line.matchAll(/(?:\bfrom\s*|\bimport\s*)(['"])([^'"]+)\1/g)) imports.add(match[2])
      const symbol = line.match(/\b(?:function|class|interface)\s+(\w+)/)
      if (symbol) symbols.push({ name: symbol[1], line: index + 1 })
    }
  }
  return { symbols, imports: [...imports].sort() }
}

async function readEntry(entry, remaining) {
  let count = 0
  const chunks = []
  const writer = new WritableStream({
    write(chunk) {
      count += chunk.byteLength
      if (count > fileLimit || count > remaining) throw new Error('An archive entry exceeded the indexed source limit.')
      chunks.push(chunk)
    },
  })
  await entry.getData(writer, { checkSignature: true, useWebWorkers: false })
  if (count !== entry.uncompressedSize) throw new Error('An archive entry has an inconsistent file size.')
  const raw = new Uint8Array(count)
  let offset = 0
  for (const chunk of chunks) {
    raw.set(chunk, offset)
    offset += chunk.byteLength
  }
  return raw
}

export async function indexZip(file) {
  if (!(file instanceof Blob) || !file.size || file.size > 8 * MiB) throw new Error('Choose a ZIP file up to 8 MiB.')
  const reader = new ZipReader(new BlobReader(file))
  const files = []
  const sources = new Map()
  let total = 0
  let entries = 0
  try {
    for await (const entry of reader.getEntriesGenerator()) {
      if (++entries > 3000) throw new Error('The ZIP contains more than 3,000 entries.')
      const path = entry.filename
      const parts = path.split('/')
      if (path.length > 512 || path.startsWith('/') || /[\\:\x00-\x1f]/.test(path) || parts.includes('..')) {
        throw new Error('The ZIP contains an unsafe or oversized path.')
      }
      const type = (entry.externalFileAttributes >>> 16) & 0o170000
      if (type === 0o120000) throw new Error('The ZIP contains a symbolic link.')
      if (entry.directory || parts.some(part => part.startsWith('.') || ignored.has(part))) continue
      const basename = parts.at(-1)
      const extension = basename.split('.').at(-1).toLowerCase()
      const language = Object.hasOwn(languages, extension) ? languages[extension]
        : ['Makefile', 'Dockerfile'].includes(basename) ? 'Configuration' : null
      if (!language || entry.uncompressedSize > fileLimit) continue
      if (entry.encrypted) throw new Error('Use an unencrypted source ZIP.')
      if (files.length >= 500 || total + entry.uncompressedSize > sourceLimit) {
        throw new Error('The ZIP exceeds the 500 file or 4 MiB indexed source limit.')
      }
      if (sources.has(path)) throw new Error('The ZIP contains duplicate source paths.')
      const raw = await readEntry(entry, sourceLimit - total)
      total += raw.byteLength
      let source
      try { source = new TextDecoder('utf-8', { fatal: true }).decode(raw) }
      catch { continue }
      if (source.includes('\0')) continue
      files.push({ path, digest: await sha256(raw), language, ...describe(source, extension) })
      sources.set(path, source)
    }
  } finally {
    await reader.close()
  }
  if (!files.length) throw new Error('The ZIP does not contain supported UTF-8 source or documentation.')
  files.sort((a, b) => a.path.localeCompare(b.path))
  return {
    files,
    sources: Object.fromEntries(sources),
    snapshot: await sha256(JSON.stringify(files.map(file => [file.path, file.digest]))),
  }
}
