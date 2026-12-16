export function sourceCitations(sources, question) {
  const ignored = new Set(['the', 'what', 'where', 'how', 'does', 'which', 'and', 'are', 'for', 'this', 'with', 'from', 'find', 'show'])
  const terms = new Set((question.toLowerCase().match(/[\w-]{3,}/g) || []).filter(word => !ignored.has(word)))
  const hits = []
  for (const [path, source] of Object.entries(sources)) {
    const pathWords = new Set(path.toLowerCase().match(/[\w-]+/g) || [])
    const pathScore = [...terms].filter(word => pathWords.has(word)).length
    for (const [index, text] of source.split('\n').entries()) {
      if (!text.trim()) continue
      const words = new Set(text.toLowerCase().replaceAll('_', ' ').match(/[\w-]+/g) || [])
      const score = 3 * [...terms].filter(word => words.has(word)).length + pathScore
      if (score) hits.push({ line: index + 1, path, text: text.trim(), score })
    }
  }
  return hits.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path) || a.line - b.line).slice(0, 10)
}
