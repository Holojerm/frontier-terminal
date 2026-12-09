// Short forms of longer copy, for lists that show many entries at once (/data's tables).

/**
 * The first sentence of a description: what a table is, without the method after it.
 * A period after a lone letter ('U.S.', 'e.g.') doesn't end a sentence.
 */
export function firstSentence(text: string): string {
  const m = /^(.+?(?<!\b[A-Za-z])[.!?])\s+(?=[A-Z“"(])/s.exec(text.trim())
  return m ? m[1]! : text.trim()
}

/** What follows the first sentence: '' for a one-sentence text. */
export function afterFirstSentence(text: string): string {
  return text.trim().slice(firstSentence(text).length).trim()
}

/** '1 row', '2,660 rows': a count and its noun, the noun singular for one. */
export function countOf(n: number, one: string, many = `${one}s`): string {
  return `${count(n)} ${n === 1 ? one : many}`
}
