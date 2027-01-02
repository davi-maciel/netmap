const fold = text => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
const words = text => text.match(/[\p{L}\p{N}+#]+/gu) ?? []

// A conservative fallback for long, similar-sounding spellings (McKinsey / Mackenzie).
function soundKey(word) {
  if (!/^[a-z]{7,}$/.test(word)) return null
  const key = word.replace(/ck/g, "k").replace(/z/g, "s").replace(/[aeiouy]/g, "")
  return key.length >= 4 ? key : null
}

function oneTypo(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false
  if (a.length > b.length) return oneTypo(b, a)
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  if (a.length !== b.length) return a.slice(i) === b.slice(i + 1)
  return a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
}

function tokens(text) {
  return [...text.matchAll(/[\p{L}\p{M}\p{N}+#]+/gu)].map(match => {
    const word = fold(match[0])
    return { word, key: soundKey(word), index: match.index }
  })
}

export function indexPeople(people) {
  return people.map(person => {
    const name = [person.first_name, person.last_name].filter(Boolean).join(" ")
    const bio = (person.bio ?? "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/[*_\x60]/g, "").replace(/\s+/g, " ").trim()
    return { person, name: fold(name), bio, names: tokens(name), details: tokens(bio) }
  })
}

function bestMatch({ word, key }, field) {
  let best
  for (const token of field) {
    const value = token.word
    let rank
    if (value === word) rank = 0
    else if (value.startsWith(word)) rank = 1
    else if (word.length >= 3 && value.includes(word)) rank = 2
    else if (word.length >= 5 && !/\d/.test(word) && oneTypo(word, value)) rank = 3
    else if (key && key === token.key && word[0] === value[0]) rank = 4
    else continue
    if (!best || rank < best.rank) best = { rank, index: token.index }
    if (!rank) break
  }
  return best
}

export function searchPeople(index, query) {
  const normalized = fold(query.trim())
  const terms = words(normalized).map(word => ({ word, key: soundKey(word) }))
  if (!terms.length) return []
  const results = []
  people: for (const entry of index) {
    let score = entry.name === normalized ? -1 : 0
    let start
    for (const term of terms) {
      const name = bestMatch(term, entry.names)
      const bio = name?.rank === 0 ? undefined : bestMatch(term, entry.details)
      if (!name && !bio) continue people
      if (name && (!bio || name.rank <= bio.rank)) score += name.rank
      else {
        score += bio.rank + .5
        start ??= bio.index
      }
    }
    const snippet = start > 12 ? "…" + entry.bio.slice(start) : entry.bio
    results.push({ person: entry.person, snippet, score })
  }
  return results.sort((a, b) => a.score - b.score)
}
