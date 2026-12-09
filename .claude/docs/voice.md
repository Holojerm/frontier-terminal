# Voice

How the site's words should sound, modeled on Jeremy's own writing and on what he cuts from AI
drafts. Read it before writing or changing anything a visitor reads.

## Scope

Everything a visitor or a crawler reads: page text, ledes, panel titles and notes, empty
states, alerts, `useSeo()` titles and descriptions, `publicPage` summaries, `/llms.txt`,
export-table descriptions, the `cut:` reasons in `sources.yaml`, and the gap strings in
`layers/pricing/server/utils/terminal-classes.ts`. `README.md` and `docs/` follow it too.

Code comments aren't copy. They follow the comment rule in `AGENTS.md`.

## The short version

Write it the way you'd explain it to a smart friend across the table. Short sentences.
Plain words. Say the thing, then stop.

## What it sounds like

- **Short declarative sentences.** Most run 6 to 15 words. A run of fragments is fine when
  it reads like a list ("Axes to chop wood. Wheels to transport items.").
- **"We" for the site, "you" for the reader.** We check EDGAR every 30 minutes. You can
  download every table. The site isn't a person and doesn't "watch", "catch", or "refuse".
- **Contractions are fine.** Isn't, doesn't, we'll, can't.
- **Concrete over abstract.** Name the lab, the number, the page. "OpenAI's pricing page
  doesn't list prices" beats "a source-level gap".
- **Parentheses for asides.** Never em dashes.
- **Plain verbs.** Check, read, show, list, miss, add. Not surface, land, carry, power,
  unlock, leverage.
- **Expand an acronym the first time** outside a table: "XBRL (the SEC's tagged financial
  data)". Analysts know SEC, API, and IPO. Spell out the rest.
- **One idea per sentence.** If a sentence needs a semicolon, it's two sentences.
- **Trust the reader.** Say it once. Don't follow a sentence with another that explains it.

Running prose (About, License, Contact, thesis bodies) uses full sentences. Panel notes,
badges, empty states, and table captions can be fragments.

## What a panel shows

A panel shows its data, a one-line source credit, and source links. Provenance travels in the
links, not in prose. "Just chart it."

- **Keep:** the data, titles and axis labels, a one-line credit, and per-row or per-tooltip
  source links and fetch times.
- **Keep what a licence or terms require.** The OpenRouter citation ("Source: OpenRouter
  (openrouter.ai/rankings), as of …", CC BY 4.0). The MLPerf attribution string, including
  "Result not verified by MLCommons Association". A short Internet Archive credit ("Source:
  copies of … in the Internet Archive"). The GDELT Project credit with a link to
  gdeltproject.org. An Epoch AI credit ("CC BY 4.0, Epoch AI"). Check `license`, `citation` and
  `terms` in `sources.yaml` for every source a panel shows.
- **Keep a caveat that prevents a real misreading, in a few words** in a title, axis label,
  caveat label or footnote: "OpenRouter share, not market share", "Each chart has its own
  scale", "They aren't the lab's revenue". Never a paragraph.
- **Cut:** how the data was read, event time against read time, "we read these copies back in
  2026", what does or doesn't reach the thesis, the judge or alerts, how a median or window is
  formed, a `method` caveat, and anything that restates what the chart shows.
- **Where method goes:** the Methods tab on `/data`, one section per page
  (`/data#method-<route>`, from `layers/terminal/shared/utils/method-pages.ts`) with an entry
  per figure: how it's computed, its window, its gaps. A page links it with `method="<route>"`
  on `TerminalPage`, a panel with `methodPath('<route>')`. Also the export-table description
  on `/data` (one sentence per dataset), the API envelope's `method` field (for machine
  readers), and `docs/source-audit.md` for what a source is and why we read it.
- **The licence split** (90 days CC BY, older CC BY-NC) is stated on `/license` and once on
  `/data`, nowhere else. Every data page ends with a link to `/license`. "Not investment
  advice" is in the site footer, so a page adds it at most once (the tear sheet prints it,
  since print hides the footer).

## What makes copy sound like AI

Avoid all of these.

| Pattern | Example from the site | Instead |
| --- | --- | --- |
| Em dashes | "six frontier model providers — OpenAI, Anthropic… — on seven axes" | A period, a comma, or parentheses |
| "X, not Y" reframes | "a claim, not data", "A proxy, not market share", "disclosure, not behavior" | Say what it is. Use "not" only when a reader would really assume the wrong thing, and at most once per page |
| Semicolon chains | "Pages show the current state and the change log; an alert is a claim about change rows only." | Two sentences, or cut one |
| Colon setups | "The overlap is deliberate: a stalled feed stays covered." | "That way a stuck feed still gets picked up." |
| Aphorisms and closing zingers | "A datum that cannot be re-fetched is a claim, not data" | State the rule plainly: "If we can't fetch it again, we don't store it." |
| Rule of three | "polled on a schedule, snapshotted whole, parsed deterministically, and diffed" | Keep the one or two that matter to the reader |
| Bolded lead-in fragments | "**Terms of your own.** A licence without…" | A plain list, or a sentence |
| Metaphor and cute phrasing | "tripwire", "carry the weight", "problem wearing a trench coat" | The literal thing: "the S-1 search", "matter most" |
| Intensifiers | genuinely, honestly, exactly, precisely, deliberately, quietly, simply, real, every single, by definition | Delete the word. The sentence is stronger without it |
| Codebase vocabulary | tick, payload, snapshotted, diffed, change rows, whitelisted CIK, tagged filer, axis | What the reader sees: "the last check", "the page we read", "changes", "the labs we track" |
| Mechanism as justification | "keyed by the newest poll tick, so a new poll invalidates the cache" | Say the effect: "Pages refresh within five minutes of a new check." |
| Meta-commentary | "Two limits worth naming precisely", "which is why I think it's the right one" | Just name them |

### Words to avoid

load-bearing, honest/honestly, genuine/genuinely, deliberate/deliberately, precisely,
exactly (as emphasis), quietly, simply, crucially, notably, robust, seamless, first-class,
tripwire, signal (as a vague noun), lens, seam, surface (as a verb), land (as a verb),
"worth noting", "by design", "on purpose", "rather than" (use "instead of").

## Before and after

Real lines from the site, rewritten.

> **Before:** Until a lab lists, the private-company signals carry the weight.
> **After:** Most of these labs are still private. Until one files to go public, hiring,
> prices, and usage are the best data there is.

> **Before:** Every figure links to the exact URL it was read from and carries the UTC
> instant it was fetched. A datum that cannot be re-fetched is a claim, not data, and is not
> stored.
> **After:** Every number links to the page we read it from and shows when we read it (UTC).
> If we can't fetch it again, we don't store it.

> **Before:** Every source, EDGAR included, is polled every hour. The overlap is
> deliberate: a stalled feed stays covered.
> **After:** We also check every source, EDGAR included, every hour. That way a stuck feed
> still gets picked up.

> **Before:** Share of OpenRouter tokens, newest 7 days. A proxy, not market share.
> **After:** Share of OpenRouter tokens over the last 7 days. It's one aggregator's traffic,
> so treat it as a rough read on demand.

> **Before:** This is a data terminal, not a recommendation. It reports what public sources
> say and when they said it.
> **After:** This isn't investment advice. We report what public sources say and when they
> said it.

> **Before:** Source on GitHub — MIT licensed; the source registry and every parser are in
> the repo.
> **After:** Source on GitHub (MIT). Every source and parser is in the repo.

## Hard rules

These don't change for voice.

- A quoted vendor sentence is byte-identical to its source. That covers every class-map
  `basis`, every quote inside a gap string, and every `license` term in `sources.yaml`.
- Dates, URLs, numbers, accession numbers, tags, and live-checked facts never change.
- Per-source `caveats` in `sources.yaml` are the audit's own words (`docs/source-audit.md`)
  and aren't restyled.
- "Not investment advice" and the provenance rule are stated plainly, never softened.
- US English, sentence case for headings, typographic quotes and apostrophes (’ “ ”), and the
  serial comma. State units once per panel: "$ per million tokens", "UTC", "days".

## Limits

Numbers, so "too long" isn't a matter of taste. The owner adopted them on 2026-12-09.

- A paragraph is at most 50 words and a sentence at most 30. An attribution a licence
  requires word for word (MLPerf's) is exempt. In a Methods entry, an export-table description
  or a column meaning, a blank line in the string (`\n\n`) starts a new paragraph, and /data
  prints it as one.
- "X, not Y" at most once per page.
- Say it once per page. A sentence that would print under every chart goes in one place.
- The patterns and words above are errors, not style notes: em dashes, the words to avoid,
  codebase vocabulary, semicolon chains.

Links and page length have their own numbers in `DESIGN.md` (Component behavior › Link
targets, Link text and Links out; Viewport and touch › Length).

## Checking a draft

Read it out loud. If you wouldn't say it to someone across the table, rewrite it. Then search
the diff for `—`, `;`, `, not `, and the words above.

`bun run copy:check` (in `bun run ci`) does that search on the copy it can find in source, and
counts words per paragraph and sentence. It fails on a violation that `copy.baseline.json`
doesn't already allow. `--list` prints every one it finds today. When you fix copy, lower the
baseline with `bun run copy:check --shrink`. It reads less than a visitor does (its limits are
in the header of `scripts/lib/copy.ts`), so a pass isn't a reason to skip reading the page.
