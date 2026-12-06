// A filing's text for the credit parsers. Unlike documentText, every tag becomes a space:
// term sheets put a label and its value in neighbouring table cells ("Issuer" | "The
// Procter & Gamble Company" | "Aggregate Principal Amount"), and dropping the tags would
// run them together.

import { pageText } from '#layers/core/server/utils/quote-match'

export function filingText(html: string): string {
  const spaced = html
    .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    // Named currency signs core's entity table doesn't hold (Amazon's euro sheet of 2026-03-11).
    .replace(/&euro;/gi, '€')
    .replace(/&pound;/gi, '£')
    .replace(/&yen;/gi, '¥')
  return (
    pageText(spaced)
      // Filers' Windows-1252 bytes written as character references: &#128; is their euro
      // sign (Meta's euro term sheet of 2026-11-04), &#146; their apostrophe.
      .replace(/[\u0080-\u009f]/g, (c) => CP1252[c.charCodeAt(0)] ?? ' ')
      .replace(/[\s ​]+/g, ' ')
      .trim()
  )
}

const CP1252: Readonly<Record<number, string>> = {
  0x80: '€',
  0x85: '…',
  0x91: '‘',
  0x92: '’',
  0x93: '“',
  0x94: '”',
  0x96: '–',
  0x97: '—',
}
