// Add/remove an id in a selection list (the edit forms' checklists).
export function toggleId(list: number[], idToToggle: number): number[] {
  return list.includes(idToToggle) ? list.filter((x) => x !== idToToggle) : [...list, idToToggle]
}

// Parse a comma-separated companions_text string into unique, trimmed names
// (case-insensitive deduplication preserving the first casing).
export function parseCompanionsText(raw: string | null | undefined): string[] {
  if (!raw) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const part of raw.split(',')) {
    const name = part.trim().slice(0, 100)
    if (!name) continue
    const key = name.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(name)
  }
  return result
}
