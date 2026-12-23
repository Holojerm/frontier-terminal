# DESIGN.md

The visual design system for this app, in the portable [DESIGN.md](https://designmd.app/)
format that Claude Code, Codex, Cursor, and friends read directly.

This file is the source of truth. `app/assets/css/main.css` and `app/app.config.ts` are
compiled from it by `/design-sync`, so run that after editing here. Hand edits to the two
generated files don't survive. `bun run design:check` enforces that app code uses only the
tokens declared here.

The brand mark works the same way: `/logo-sync` writes `app/components/Brand/Logo.vue` from
the Brand mark section below, `bun run brand:generate` derives the favicon, app icon and share
image from that component, and `bun run brand:check` fails the build when they drift.

This file covers what a visitor sees and reads (color, type, space, motion, component behavior,
and the voice of the copy). Architecture and stack decisions live in `AGENTS.md`.

---

## Identity

Frontier Terminal is an instrument. Someone opens it to find out what a lab's API costs this
morning, how many people it is hiring, what it told the SEC, and where each number came from.
The design serves that and nothing else.

- **Personality:** instrumented, dense, unsentimental
- **References:** a trading terminal's information density; EDGAR's refusal to decorate;
  flight-deck instrumentation, where every marking is a reading
- **Audience:** investors and operators who check it daily, know the domain, and want the
  number and its provenance rather than a narrative about them
- **Density:** terminal-dense in data, comfortable in prose. Panels tile across a wide screen
  the way a monitor wall does, tables run at `text-sm` with tight rows, and the few pages of
  running text keep a reading column.
- **One design language:** every page is built from the primitives in Component behavior ›
  Terminal primitives. A page that hand-rolls a table, a card, an empty state or a source
  footer will drift, so fix the primitive instead of keeping a local copy.
- **Motion:** minimal. Motion confirms and never decorates.
- **Iconography:** Lucide (`i-lucide-*`), bundled locally via `@iconify-json/lucide`. Line
  icons at default weight. Never emoji, never a second icon family.
- **Color mode:** dark-first. Dark is the primary design target and the fallback when a
  visitor states no preference. Light is a first-class equal, checked in the same axe sweep.
  Every decision is made in dark, then verified in light.

### Never

- Gradients as decoration, glassmorphism, or drop shadows used for style rather than elevation
- More than one accent color visible in a single viewport
- Pure black (`#000`) or pure white (`#fff`) as a surface color
- Emoji as UI iconography
- A figure rendered without its source link and its fetch timestamp within reach (provenance
  is the product)

---

## Brand mark

A frontier, and the edge that has crossed it. A dim rule runs the full width (the line
everything on this site is measured against), and above it a solid mass climbs in three steps
from left to right. Two elements, one flat fill, one opacity step.

It is abstract on purpose: `bun run rename` can't rewrite a picture, so an initial would keep
spelling the template's name after a rename.

The mark lives in `app/components/Brand/Logo.vue` and nowhere else. `bun run brand:generate`
derives every standalone file from that component:

| Generated file | Size | What it is |
|---|---|---|
| `public/favicon.svg` | 32 grid | The browser tab. Carries its own ground — a transparent mark vanishes against a dark tab strip. |
| `public/apple-touch-icon.png` | 180×180 | iOS home screen. Full-bleed: iOS applies its own corner mask, so baking one in double-rounds it. |
| `public/icon-192.png` | 192×192 | Android/desktop "Add to Home Screen", via `manifest.webmanifest`. Maskable-safe: the mark's bounding square covers 56% of the icon — bounding a *square* inside Android's 80%-diameter safe-zone *circle* takes a smaller number than the circle itself, not the same one (`MASKABLE_COVERAGE` in `scripts/generate-brand-assets.ts`). |
| `public/icon-512.png` | 512×512 | Same treatment, larger — the splash-screen source in `manifest.webmanifest`. |
| `public/og.png` | 1200×630 | Every link preview of this site — mark, app name, one sentence. |
| `shared/utils/brand-colors.generated.ts` | — | `theme_color`/`background_color` for `manifest.webmanifest`, resolved from the Color roles table below — a manifest has no color mode either. |
| `public/email-logo.png` | 64×64 | The header of every transactional email, referenced by absolute URL. PNG because Gmail drops SVG; transparent so it sits on the card. |
| `emails/theme.generated.css` | — | The Tailwind theme `bun run email:build` compiles emails with — the `email-*` roles below as hex, plus the font stacks. Email clients do not support CSS variables. |

`bun run brand:check` (part of `bun run ci`) fails the build when those files no longer match
the component. Without it, a favicon left behind by a redesign throws no error.

### Construction

- **Grid:** 32×32 viewBox, geometry on whole and half units only.
- **Optical box:** the glyph spans 3→29 across and 7→25 down, so it is centred with room to
  breathe once an icon square is drawn around it.
- **The rule:** full width, 2.5 units tall, at `opacity .5`, separated from the mass above it
  by a 2-unit gap. It is the reference line, so it never competes with the reading.
- **The mass:** one closed path, three treads of 8.5/8.5/9 units rising 4 → 9 → 13.5 units
  above the rule. It is one connected edge, so it never reads as a bar chart.
- **Corners:** square. The mark is drawn at instrument precision; `--ui-radius` softens
  controls, not readings.
- **Fill:** `currentColor`, one flat fill plus a single opacity step. No stroke, no gradient,
  no second hue.
- **Minimum size:** 16px. A mark that stops reading at favicon size is a different mark.
- **Clear space:** half the mark's height on every side. In the lockup that is the `gap-2`
  between glyph and wordmark.

### Color roles

A PNG has no color mode, so each role below resolves to a concrete ramp token instead of a
`--ui-*` alias (the aliases flip between light and dark, and a file has to pick one). This app
is dark-first, so those files pick dark.

| Role | Token | Where it lands | Measured |
|---|---|---|---|
| `icon-ink` | `--color-iris-400` | The glyph inside the app icon | 7.01 on the ground |
| `icon-ground` | `--color-zinc-950` | The square behind it | — |
| `og-mark` | `--color-iris-400` | The mark on the share image | 7.01 |
| `og-ground` | `--color-zinc-950` | Share image background | — |
| `og-ink` | `--color-zinc-50` | Share image title | 19.06 |
| `og-muted` | `--color-zinc-400` | Share image description and footer | 7.59 |
| `manifest-theme` | `--color-zinc-950` | `theme_color` in `manifest.webmanifest` — the browser UI tint once installed | — |
| `manifest-ground` | `--color-zinc-950` | `background_color` in `manifest.webmanifest` — the splash screen before the app paints | — |
| `email-page` | `--color-zinc-100` | Email background behind the card | — |
| `email-card` | `--color-zinc-50` | The card itself. Not white: pure white is on the Never list for surfaces, and an email is a surface | — |
| `email-rule` | `--color-zinc-200` | Card border, the rule above a footnote, and row separators | — |
| `email-ink` | `--color-zinc-900` | Email headings, and the secondary button | — |
| `email-body` | `--color-zinc-800` | Email body copy | — |
| `email-muted` | `--color-zinc-500` | Email captions, footnotes, timestamps, the outside-the-card footer link | — |
| `email-accent` | `--color-iris-600` | Email primary button, and the mark in `public/email-logo.png` | — |
| `email-on-accent` | `--color-white` | Text on an email button | — |
| `email-bad` | `--color-rose-700` | Ops alert tone for failures (`error`, white-on-solid 6.03) | — |
| `email-warn` | `--color-amber-800` | Ops alert tone for anything unclassified (`warning`, 7.09) | — |
| `email-good` | `--color-emerald-700` | Ops alert tone for recoveries (`success`, 5.36) | — |

`icon-ink` is the 400, where the in-app accent uses the 600 in light mode. On a zinc-950
ground the 600 measures 3.51:1 and the 400 measures 7.01:1. An icon is read at 16px on someone
else's dark dock, the hardest case this palette has.

In-app the mark takes `text-primary` and follows the color mode. These roles exist only for
the files that can't: a PNG, a JSON manifest, and email, which has neither a color mode nor CSS
variables. The `email-*` tones use the same shades as the semantic assignments in Color, so a
failure reads as `error` in the inbox too.

### Never

- A second mark. If a surface seems to need a different logo, the logo is wrong.
- Effects: shadow, gradient, outline, rotation, or animation on the mark.
- The wordmark in anything but the display face at weight 500 (DESIGN.md › Typography).
- Hand-editing anything in `public/` (or `shared/utils/brand-colors.generated.ts`) that this
  pipeline generates.

---

## Color

### Primary ramp — `iris`

A cool blue-violet, and the one accent. It is deliberately not a status hue. The site spends
green on "up", red on "down", amber on "notable" and sky on "for information", so a brand in
any of them would say something it doesn't mean.

| Shade | Hex | Shade | Hex |
|---|---|---|---|
| 50 | `#f4f5ff` | 500 | `#7c5fff` |
| 100 | `#eaeaff` | 600 | `#6c3efa` |
| 200 | `#d7d7ff` | 700 | `#582dd4` |
| 300 | `#bab8ff` | 800 | `#4624aa` |
| 400 | `#978aff` | 900 | `#381f8a` |
| | | 950 | `#1f0f53` |

### Semantic assignments

| Role | Color | Use |
|---|---|---|
| `primary` | `iris` | CTAs, active nav, focus rings, links |
| `secondary` | `zinc` | Secondary actions — deliberately not a second hue |
| `neutral` | `zinc` | Text, borders, surfaces |
| `success` | `emerald` | Confirmations, a figure that moved up |
| `info` | `sky` | Neutral notices, ticker-grade changes |
| `warning` | `amber` | Reversible risk, notable changes |
| `error` | `rose` | Failure, destructive actions, critical alerts |

The neutral is `zinc` because with a violet accent a blue-tinted `slate` makes the whole page
one hue, and the accent stops standing out.

Semantic colors resolve one to three steps darker than NuxtUI's 500 default in light mode, and
to 400 in dark. NuxtUI's defaults fail WCAG AA in light mode both as text on their own 10% tint
(`subtle` alerts and badges) and as white text on the solid fill (`solid` buttons).

Light mode, measured against `bg-default` (white) and `bg-elevated` (zinc-100):

| Role | Light shade | Text on tint | White on solid | As text on elevated |
|---|---|---|---|---|
| `primary` | 600 | 4.90 ✓ | 5.66 ✓ | 5.15 ✓ |
| `secondary` | 600 | 6.66 ✓ | 7.72 ✓ | 7.02 ✓ |
| `success` | 700 | 4.67 ✓ | 5.36 ✓ | 4.88 ✓ |
| `info` | 700 | 5.06 ✓ | 5.86 ✓ | 5.33 ✓ |
| `warning` | 800 | 6.08 ✓ | 7.09 ✓ | 6.45 ✓ |
| `error` | 700 | 5.04 ✓ | 6.03 ✓ | 5.49 ✓ |

Dark mode, measured against `bg-default` (zinc-900) and `bg-elevated` (zinc-800):

| Role | Dark shade | Text on tint | Ground on solid | As text on elevated |
|---|---|---|---|---|
| `primary` | 400 | 5.42 ✓ | 6.24 ✓ | 5.25 ✓ |
| `secondary` | 400 | 5.75 ✓ | 6.75 ✓ | 5.68 ✓ |
| `success` | 400 | 7.69 ✓ | 9.14 ✓ | 7.68 ✓ |
| `info` | 400 | 6.96 ✓ | 8.13 ✓ | 6.84 ✓ |
| `warning` | 400 | 8.48 ✓ | 10.29 ✓ | 8.65 ✓ |
| `error` | 400 | 5.42 ✓ | 6.19 ✓ | 5.20 ✓ |

Warning needs 800 specifically in light; amber-700 reaches only 4.39:1 on its tint.

The light-mode primary is `iris-600` so the table above has no exception. At 500 the accent
measures 3.76:1 on its own tint and 4.25:1 on the page, both under AA. A shade that passes is
cheaper than a rule to remember.

### Surface and text rules

Use the semantic utility, never a numbered scale. `text-gray-900` is a build failure.

| Intent | Token |
|---|---|
| Page background | `bg-default` |
| Sectioned / subtle background | `bg-muted` |
| Cards, modals, popovers | `bg-elevated` |
| Hover state on a surface | `bg-accented` |
| Body copy | `text-default` |
| Headings | `text-highlighted` |
| Secondary / captions | `text-muted` |
| Placeholders, disabled | `text-dimmed` |
| Default border | `border-default` |
| Emphasized border | `border-accented` |

One light-mode trap the token names don't warn about: secondary text on an elevated surface is
`text-toned`, not `text-muted`. zinc-500 on zinc-100 is 4.39:1 (under AA), though it clears on
the page ground (4.83). A panel or card with its own `bg-elevated` uses `text-toned` (7.02) for
captions and stamps. Dark mode has no such problem: `text-muted` resolves to zinc-400, which
reads 6.75 on the page and 5.68 on an elevated surface.

---

## Typography

### Families

| Token | Family | Use |
|---|---|---|
| `font-display` | JetBrains Mono, 500 | `h1`–`h3`, the wordmark, numerals in stat tiles |
| `font-sans` | Inter | Body, UI, labels, everything else |
| `font-mono` | JetBrains Mono, 400 | Code, IDs, keyboard keys, tabular data |

Headings are set in the mono face at weight 500 with `-0.03em` tracking. Display and data are
one family at two weights, because a heading here names a reading and so uses the readings'
face. Body copy isn't an instrument, so it gets a proportional face.

That makes two webfonts. The mono display face costs nothing extra because `font-mono` already
loads it.

### Scale

| Token | Size | Line height |
|---|---|---|
| `text-xs` | 0.75rem | 1.4 |
| `text-sm` | 0.875rem | 1.5 |
| `text-base` | 1rem | 1.65 |
| `text-lg` | 1.125rem | 1.6 |
| `text-xl` | 1.375rem | 1.4 |
| `text-2xl` | 1.75rem | 1.3 |
| `text-3xl` | 2.125rem | 1.2 |
| `text-4xl` | 2.5rem | 1.15 |
| `text-5xl` | 3.125rem | 1.05 |

The top three steps are shorter than the template's because a monospaced face sets about 15%
wider per character (an `h1` of "Frontier Terminal" at 3rem mono overruns a phone). Body copy
stays at `text-base` with a 1.65 line height, looser than Tailwind's default, because the prose
pages are for reading. Never set arbitrary sizes (`text-[13px]`).

`text-xs` is the floor: no text sets smaller, anywhere. NuxtUI's `sm` and `xs` badges default to
10px and 8px, so `app.config.ts` sets both badge sizes to `text-xs`. SVG charts draw their
labels at 12.

### Roles

A size names a role, and each role has one size. The primitives apply these. A page never picks
a heading size of its own.

| Role | Size | Token | Set by |
|---|---|---|---|
| Page title (`h1`) | `text-2xl` | `text-highlighted` | `TerminalPage` |
| Page lede | `text-sm` | `text-muted` | `TerminalPage` |
| Group title (`h2`) | `text-sm` | `text-highlighted` | `TerminalGroup` |
| Panel title (`h2`, `h3` in a group) | `text-sm` | `text-highlighted` | `TerminalPanel` |
| Panel note | `text-xs` | `text-toned` | `TerminalPanel` |
| Card title (`h3`) | `text-sm` | `text-highlighted` | `TerminalCard` |
| Figure value | `text-lg` mono, `text-xl` from `sm` | `text-highlighted` | `TerminalFigure` |
| Table header | `text-xs` | `text-muted` | `TerminalTable` |
| Table body | `text-sm`, `text-xs` nested | `text-default` | `TerminalTable` |
| Provenance, captions | `text-xs` | `text-toned` | `TerminalSources`, `TerminalProvenanceTag` |

The `h1` is `text-2xl` because a page title names the screen the way a terminal function key
does. The data below it is the content.

---

## Space, shape, elevation

- **Spacing:** standard Tailwind scale only (1, 2, 3, 4, 6, 8, 12, 16, 24). No invented values.
- **Container:** `120rem` max width (`--ui-container`), tuned for 1440–1920px screens: two
  panels side by side on a laptop, three on a wide monitor, and no dead margin either side of
  a 1920px window. Use `<UContainer>` for page shells, since it reads this variable and a
  hardcoded `max-w-*` won't. Running text never takes the full width: prose sits in
  `max-w-2xl`, and `TerminalPage`'s `narrow` prop caps a prose page at `max-w-3xl`.
- **Rhythm:** `gap-6` between panels, `p-3` inside them, `py-2 px-3` per table cell. Panels
  tile with `grid gap-6 lg:grid-cols-2` (add `2xl:grid-cols-3` for small ones); below `lg`
  everything is one column. Panels that share a row carry tables of the same row count, so
  neither leaves a block of empty panel under the shorter one.
- **Gaps are smaller than data:** a lab with nothing to show takes one line, never a card or a
  panel of its own the size of a lab that has figures. Several such labs share one line.
- **Radius:** `0.25rem` base (`--ui-radius`). Tight. Nothing is a pill except avatars and badges.
- **Borders:** 1px, `border-default`. Structure comes from borders and spacing, not shadows.
- **Elevation:** dark mode elevates with lighter surfaces (`bg-elevated`), never shadows.
  Light mode may use at most `shadow-sm` on genuinely floating elements (popover, dropdown).

---

## Motion

- Duration `150ms` for state changes, `200ms` for entrances. Nothing slower.
- Easing: `ease-out` entering, `ease-in` leaving.
- Respect `prefers-reduced-motion`: all non-essential motion drops to zero duration.
- No entrance animation on page content. Skeletons over spinners for loads above 300ms.

---

## Component behavior

- **Buttons:** NuxtUI defaults already carry `font-medium` and derive radius from `--ui-radius`,
  so no override. Primary = solid iris, secondary = outline neutral, destructive = solid
  error. One primary button per view.
- **Cards:** NuxtUI `subtle` variant (elevated surface, hairline ring, no shadow). Padding
  stays on the component default (`p-4`, `p-6` from `sm`), which is already mobile-first.
- **Inputs:** 1px border, `bg-default`. Focus shows a 2px primary ring, never a glow.
- **Focus:** every interactive element has a visible focus-visible ring. Never `outline: none`
  without a replacement.
- **Navigation:** two rows, like a terminal's command line over its function keys. The top
  row is the mark, a **Lab pages** menu (one lab across every axis; on a lab page it reads
  that lab's name), and the settings menu.
  Below it, from `lg` up, the **axis bar**: one `UNavigationMenu` with the datasets grouped
  under four menus, **The labs** (API prices, Demand, Releases, Revenue, Hiring, Incidents,
  Safety disclosures), **Companies** (Who's tied to whom, Hyperscalers, Credit),
  **Infrastructure** (GPU prices, Chips & servers, Power) and **Track record** (Claims vs
  filings, Signal tests), each item with a one-line description, then **Alerts**, **Theses**
  and **Data** as links. The logo is the way home. A group is marked active when any page in
  it is. The groups live in `layers/terminal/app/utils/site-nav.ts`; the drawer, the footer's
  site map and the front page's sections read the same list, so a dataset has one name: its
  menu label is also its page's H1 and the first words of its `<title>`
  (`layers/terminal/test/site-nav.test.ts` fails otherwise). The footer's site map adds a
  fifth column, More (Alerts, Theses, Data). The other reference pages (About, License,
  Contact, Privacy) live in the footer.

  Below `lg` the axis bar collapses into a right-side `USlideover` behind an `i-lucide-menu`
  trigger. The drawer carries the whole site map, because below `lg` it is the only navigation
  there is. It opens on two tabs, **By lab** (the nine lab pages, first) and **By dataset**
  (the four groups), so the lab list and The labs' datasets never sit side by side; a dataset
  page opens it on By dataset. Below the tabs come the entry points and the reference pages.
  Drawer rows are `size="lg"` and `block`, left-aligned, since full-width rows are the easiest
  thing on a screen to hit. Each group is introduced by a real heading, not a styled `div`.
  The drawer closes on route change instead of on click, so redirects close it too. Never let
  either row wrap to two lines or scroll sideways.
- **Links:** inline prose links are `text-primary` and underlined (see Accessibility ›
  Contrast). Standalone links in navigation or footers are color-only by design.
- **Long-form content:** markdown renders through NuxtUI's `Prose*` components, which already
  read the token layer. Two of their defaults contradict this file and are overridden in
  `app.config.ts` under `ui.prose`: `h1`–`h3` drop `font-bold` for the display face's own 500,
  and inline links get a real `underline` instead of a hover-only bottom border. Measure is
  `max-w-2xl`.
- **Empty states and gaps:** four labels, worded once in
  `layers/core/shared/utils/empty-states.ts`, each saying whose side the absence is on. A real
  zero is a figure and prints as 0. *Not covered*: we don't track this axis for this entity (we
  don't probe Mistral; Meta posts no public job feed). It hides the panel or row, and the tab
  or page names every such axis in one "Not covered for Mistral: …" line
  (`TerminalNotCovered`), each reason behind an info control. *None filed*: a filer we read
  has filed no such figure (OpenAI files no revenue). *Not disclosed*: a source we read
  doesn't state it (a price page that names no flagship, a board with no infrastructure
  department). *Not readable*: the source states it and we can't read it (Moonshot's price
  table, drawn by scripts; a feed with no row parsed yet). The last three are stated where the
  number would have been, never as a zero or a bare dash, with one line saying why and at
  most one action. `TerminalGap` renders both forms. No illustrations.
- **A gap is a typed fact, decided once.** A figure is a `Measured` (same file): a value, or
  a `Gap` holding one of the four labels and its reason. Never neither, and never a
  stand-in. Why a figure is absent for an entity comes from one resolver in the layer that
  owns the dataset (`revenueGap`, `demandGap`, `rampGap`, `powerGap`, `priceCellGap`,
  `listedGap`, `feedFigureGap`), and every page that prints the figure calls it: the lab
  page, the tear sheet, compare and the dataset page state the same label and the same
  reason. A payload that didn't load is *Not readable*, never a finding about the source.
  `TerminalMeasured` draws a `Measured`, and `TerminalFigure` takes a `Gap`, so a caller has
  no missing value to format. The shared formatters hold the same line: `money`, `sharePct`
  and `gpuHour` take a number and refuse anything else, so none can print a missing value
  as `$0.00` or a dash. A table cell follows it too: a column with no slot prints the row's
  value, a `Measured` as its value or its gap, and nothing for a missing one (the cell is
  empty and marked `data-empty`, which drops its label from a phone's stacked row).
  `TerminalCell` draws the same three cases in a slot. A cell is left empty only where no
  figure applies (a cached price a page lists none of, a day before a series began, a
  second cell of a row whose first already states the gap); a figure a reader would expect
  there is a `Measured`. `bun run gaps:check` fails on a label written outside that file
  and on a missing value coerced for display (`?? 0`, `|| ''`, a lone dash) in `app/` or
  `shared/utils`. Every page is converted and `gaps.baseline.json` is empty, so a new
  stand-in fails the build outright; a line that is not a figure (a sort key, a tally's
  start) carries `gap-check-ignore` and why. A test builds every lab's shared measures on
  all three surfaces from the fixture-filled store and holds them to one gap, and the lab
  page's table cells to the dataset pages' resolvers
  (`layers/terminal/test/fixture-fill.test.ts`).
- **Alerts:** the description renders at full opacity. NuxtUI dims it to 90%, which takes
  info-700 on its own tint from 5.06:1 to 3.9:1 (below AA) on the line that carries the
  alert's content.
- **Tables:** `font-mono` for numeric columns, right-aligned. Row separators, not zebra
  striping. The first column is the row header (`<th scope="row">`). A row whose source has
  nothing to show keeps its label and its source cells and states the gap in one cell spanning
  the rest. `UTable` can't express either (every cell is a `td`, and a `colspan` doesn't
  remove its neighbors), so every table is `TerminalTable`.
- **Repeated gaps:** labs that state the same gap share one line after the rows with figures
  (`TerminalTable` `foldGaps`): the gap, then the labs, each with its own reason behind an info
  control. A column that would repeat one reason down most rows is a group line over those
  rows instead (`group`).
- **Phones:** a table that would scroll sideways below `sm` stacks instead (`TerminalTable`
  `stack`): each row is a short block, the row header first, then one label/value line per
  cell. Columns marked `stack: 'inline'` (a time, a lab, a topic) share one unlabelled line, and
  `stack: 'hide'` drops a secondary column. `stack: 'labelled'` shares the line and keeps its
  label in front, for a figure that reads as nothing without one ("5-year 275bp"): a row of six
  figures is three lines instead of six. A row header marked `inline` starts that shared
  line instead of taking its own, for a row that fits on one (a provider, its price, its
  source). A labelled cell whose only content is marked `data-empty` (a dash for a kind the
  row does not have) drops off the stacked row, so a sparse matrix prints only what is
  there. A statement with more periods than a phone line holds prints the newest, its
  year-ago match and the last full year, with one button for the rest. A table left to
  scroll sideways fades at the edge it clips, so the reader can see there is more.
- **Scroll:** a page never scrolls a box inside a scroll for its main reading. The page's
  primary table (the release list, the incident log, the price catalog, the alerts) runs as
  long as its rows (`TerminalTable` `flow`), with its header sticky under the site header.
  So does a table whose rows are all the reading, like the like-for-like price matrix, where
  a cap would hide four of nine labs.
  A primary table of hundreds of rows prints a page of them at a time: the price catalog
  prints 25 (a phone stacks each to about 170px), with `UPagination` under it and one control
  that prints them all for find-in-page. The page is in `?page=` and the pager's controls are
  links, so every page of rows is server-rendered and a crawler can walk them.
  `TerminalPager` with `param` is that pager (the track record prints 20 alerts a page). A
  secondary table whose stacked rows would run past the length budget pages the same way
  under its own parameter (`?passages=`, `?ties=`, `?calls=`, `?guidance=`, a judged claim's
  `?verdicts-5=`). With `rowId`, a link to a row on another page opens that page, so an
  alert's link to `/signals#call-<id>` still lands on its call. Without `param` the page is
  kept in the browser, for a list already behind a toggle.
  A secondary table in a multi-panel layout scrolls in its own box, capped at 70% of the
  small viewport height (`70svh`, never `dvh`: a dvh cap resizes as the mobile URL bar shows
  and hides, and the page jumps mid-scroll), header sticky to the box. A box that scrolls is a
  named, focusable region so a keyboard can scroll it. Its clipped edges fade (a mask, dropped
  while the box has focus so the focus ring shows).
- **Source cells:** a citation in a table cell is one line: the host as a link, the age and
  exact fetch stamp in its tooltip and a screen-reader `<time>`. The panel footer prints every
  source with its visible age, so provenance stays within reach while a row stays one line.
  A second citation in a row whose source cell prints the same host links by name instead
  (`named`: the catalog's "model page" beside a context window).
- **Link targets:** a link opens a page a person can read. A source we fetch as JSON, XML,
  CSV, a feed, an API endpoint, an archive or a bare EDGAR folder is cited by its readable
  page (the filing's index page, the job board, the status page). The fetched URL follows as
  a second link labelled with its format ("JSON"), so provenance keeps both.
- **Link text:** says where the link goes: a name, a host or a document. A date or time
  alone is never link text. It sits beside the link or in its tooltip.
- **Links out:** every data page links from its body to a related page of the site: the
  lab, the filing, the dataset its figures feed. The menu and the footer don't count.
  The browser sweep (`test/a11y/accessibility.spec.ts`) checks these three on every route
  inside `main`. A link to a machine-readable target passes only when it carries
  `data-format`. `/about`, `/contact`, `/license` and `/data` are not data pages, and a link
  to one is not a link out.
  `test/lib/page-rules.ts` has the definitions, and `page-rules.baseline.json` holds the
  routes that break a rule today, a list that only shrinks.
- **Failing sources:** the page's as-of stamp is the newest check of any source. A source
  whose checks have all failed for six hours keeps its last datum, so its citation says
  "checks failing since" with the time, in `text-warning` (a warning icon in a table cell). A
  readout cell or feed row built on that source repeats the line under its figure.
- **Tabs:** a page whose panels answer several separate questions (one lab across every axis;
  hiring's openings, buildout, departments and pay; power's sites, suppliers, debt and grid;
  the listed companies, the graph and the suppliers on Who's tied to whom; the hyperscalers'
  own capex and backlog, and what they report on the labs; a GPU-hour's price, and how full
  the capacity looks; OpenRouter's newest week, and its history by week) splits them into
  `TerminalTabs`. The open
  tab is in `?tab=`, every tab renders on the server and stays in the document, and an
  anchor into a closed tab opens it. The overview and single-question pages never tab.
- **Charts:** drawn at their box's own pixel width, so a chart fills its panel and its labels
  stay 12px at any width. A line chart has three inks (primary, highlighted, muted). A fourth
  series is muted and dashed, a fifth muted and dotted, in the legend and the hover readout too.
- **Settings:** one `i-lucide-settings-2` button opens `TerminalSettings`, a popover with color
  mode, time zone, clock, date form, relative ages, dollar-figure form, row spacing, and a lab
  watchlist. Every setting lives in this browser's localStorage and applies after hydration,
  because page HTML is cached and shared. The server always renders New York time, compact
  figures and registry order. Row spacing is the exception: an inline head script sets `data-density` on
  `<html>` before first paint, and tables style it with `in-data-[density=compact]:`.
- **Times:** one form everywhere, from `layers/core/shared/utils/terminal-format.ts`: a date
  reads 'Dec 7, 2026' and a time 'Dec 7, 2026, 9:54 PM ET', in New York time (every header
  promises it) until the reader picks another zone or clock. The year always shows, so a
  permalink or a printed sheet reads the same next year; only a chart's axis ticks drop it.
  ISO is for exports, the API and MCP, and the `<time>`'s `datetime` and tooltip, which keep
  the exact stored UTC value. Components read through `useStamps()`: `absolute` for an
  instant, `day` for a date (a stored YYYY-MM-DD prints as stored and never shifts; an
  instant prints as its date in the reader's zone), and `relative` ('3h ago') only for a
  source's age. A column keeps one form all the way down: a "When" column is absolute, never
  relative for its first rows and absolute after. Starred labs reorder only lists in registry
  order, never a ranking, a timeline or a chart's stack.
- **Labs:** one name each (`LAB_DISPLAY`: "Alibaba" and "Moonshot AI", never "Alibaba's
  Qwen" or a vendor's "Mistral AI"), and one order, OpenAI, Anthropic, Google, xAI, Meta,
  Mistral, DeepSeek, Alibaba, Moonshot AI, for any list keyed by lab (`inLabOrder`). A
  ranking or a timeline keeps its own order.
- **Deltas:** a sign the reader can see, never a color: `+12`, `−3` (U+2212), `±0`. Formatted
  once, in `layers/core/shared/utils/terminal-format.ts`. So is every other figure: a negative
  is `grouped()` (never `toLocaleString`'s hyphen), a GPU-hour price is `gpuHour()` at two
  decimals with `exactUsd()` in its tooltip, a count too big for a cell is `compactCount()`, a
  percent is `percent()` (prose), `sharePct()` (a 0..1 share, one decimal) or `signedPercent()`
  (an error against a filed figure), a stated round figure is `roundBillions()`, a filed one
  beside it is `preciseUsd()`, and a vendor's enum or key (`SOFTWARE_ENGINEERING`,
  `batch_long_context`, `NVIDIA CORP`) reads through `boardLabel()`, `tierLabel()` or
  `edgarName()`. A delta takes `text-muted` beside its figure, because green and red would read
  as good and bad, and a price rise is neither. No component calls `toLocaleString` or
  `toFixed` itself. A test fails on it.

### Terminal primitives

Every page is composed from these, in `layers/core/app/components/Terminal/`. They own the
classes, and a page passes data and copy. Their prop shapes live in
`layers/core/app/types/terminal-ui.ts`, and the words for a feed with nothing to show live once
in `layers/core/app/utils/feed-gap.ts`.

| Primitive | What it is | Replaces |
|---|---|---|
| `TerminalPage` | The page header (optional back link, `h1`, lede, as-of stamp, a header slot), the one error alert, and the notice that part of the page is a route's last good payload (shown while D1 refuses reads) | Per-page headers in three sizes; thirteen copies of the error `UAlert` |
| `TerminalPanel` | The shell every reading sits in: 1px border, a `bg-muted` header strip with the `h2` title, a one-line note and a `#meta` slot, the body, and a footer for sources and the "more" link | Bare `section`s, the one `bg-elevated` band, fourteen hand-written "more" links |
| `TerminalGroup` | A run of panels under one `h2`, a one-line note and a rule: the home page's four nav groups | Interleaved panels with no heading over them |
| `TerminalTable` | Semantic table: caption, row header, numeric alignment, a spanning gap cell, folded gap lines and group lines, a band row of `colgroup` headings, a stacked phone form, its own scroll box with a sticky header and edge fades | Eighteen hand-rolled tables with drifting padding and header tokens |
| `TerminalCard` | One lab, one filing, one claim — a bordered tile inside a panel, with a title row and a sources footer | Seven per-lab `article`s |
| `TerminalGap` | A stated absence: inline (in a table cell, reason behind an info control) or block (dashed box, title, reason, one action) | `EmptyState` and six re-codings of the feed states |
| `TerminalSources` | The provenance footer: one `TerminalProvenanceTag` per source, caveat controls, license | Three layouts of the same footer |
| `TerminalFigure` | A labelled reading: label, value, delta, a sub-line, and its provenance | Ad-hoc large numbers in four sizes |
| `TerminalFacts` | Label/value pairs as a `dl` grid | Four hand-built `dl`s |
| `TerminalBar` | A share bar: one track, one fill, decorative (`aria-hidden`) — the number beside it is the reading | Three bars at three heights |
| `TerminalPrice` | The in/out price pair in $ per million tokens | Four renderings with two label tokens |
| `TerminalExpand` | The full table behind a reading, closed by default, kept in the document. `phone` folds on a phone only, for detail that sits beside its chart on a wide screen (a thesis reading's inputs) | Three hand-built "Show the table" toggles and a `<details>` |
| `TerminalChartGrid` | Small multiples, one chart per item: two and three to a row from `sm`. On a phone the first three show and one control opens the rest, all of them kept in the document | A dozen one-column charts, three phone screens of the length budget |
| `TerminalTabs` | A page's sections as tabs: `?tab=` in the URL, every tab server-rendered, anchors open their tab | Fifteen stacked panels on the lab page |
| `TerminalPager` | A long list a page at a time: in the URL (`param`, linked and server-rendered) for a table of hundreds of rows, or in the browser for a list behind a toggle | A pager hand-built per table |

Surfaces: the page and every panel body are `bg-default`, so secondary text there is
`text-muted`. The panel header strip is `bg-muted`, so its note is `text-toned`. Nothing on
a reading page sits on `bg-elevated`. That surface is for popovers and the drawer.

---

## Voice

Copy has its own guide: [`.claude/docs/voice.md`](.claude/docs/voice.md). Read it before writing
anything a visitor reads.

---

## Accessibility

WCAG 2.2 AA is the floor. Two gates enforce it, and they see different things.
`bun run design:check` reads source for patterns a regex can catch. `bun run test:a11y` runs
axe in a real browser against every public route in both color modes, the only way to check a
rendered contrast ratio. What neither can judge (whether a label describes its field, whether
alt text is meaningful) is left to review.

### Contrast

| Intent | Minimum |
|---|---|
| Body copy, labels, any text below `text-xl` | 4.5:1 |
| `text-xl` and up | 3:1 |
| Borders, focus rings, icons that carry meaning | 3:1 |
| Disabled text, decorative rules | none |

The semantic tokens in Color are vetted in both color modes. A numbered scale is a build
failure because `text-zinc-500` can pass in light mode and fail in dark. The token layer is
the contrast guarantee.

**Never convey state by color alone.** Every status pairs its color with an icon or a word.
`<UBadge color="error" icon="i-lucide-x">Failed</UBadge>`, never a bare red dot.

The same rule covers inline links: a link inside a paragraph is underlined
(`underline underline-offset-2`), because `text-primary` alone sets it apart from the
surrounding prose by color only. Links that are plainly links by position (nav items, footer
rows, buttons) don't need it.

### Keyboard and focus

- Every interactive element is reachable and operable by keyboard, in DOM order.
- A visible `focus-visible` ring on everything focusable: 2px, `primary`. Suppressing the
  outline without replacing it is a build failure.
- No positive `tabindex`. `tabindex="-1"` is for programmatic focus targets only.
- Handlers go on a `<button>`, an `<a>`, or a NuxtUI component, never a `<div @click>`.
  Those bring roles and keyboard support for free.
- A skip link is the first focusable element on the page, pointing at `#main`.
- Nothing focused or jumped to stops under the sticky header. `main.css` puts
  `scroll-margin-top` on the targets inside `main` and `footer`, never `scroll-padding` on
  `html`: that also covers the header's own buttons, so closing a header menu would scroll
  the page.

### Structure and labels

- `<html lang>` is set (`nuxt.config.ts` → `app.head.htmlAttrs`).
- One `<h1>` per page. Heading levels never skip.
- Landmarks on every page: `header`, `nav`, `main` (id `main`), `footer`.
- Every image and avatar carries `alt`. Decorative images take `alt=""` (an empty string,
  not a missing attribute).
- Form fields get a visible label through `<UFormField>`. A placeholder is not a label.
- Icon-only buttons need `aria-label`, or a screen reader announces an unlabeled button.

### Viewport and touch

- **Height:** `min-h-dvh`, never `min-h-screen`. Mobile browser chrome makes `100vh` taller
  than the visible viewport, which hides the bottom of the page under the URL bar.
- **Overscroll:** the page doesn't bounce. `main.css` sets `overscroll-behavior-y: none` on
  `html` and `body`, so scrolling past the top or bottom stops on iOS and Mac trackpads
  instead of rubber-banding the sticky header and page background. It is vertical only, so
  horizontal swipe-back still navigates. It costs the mobile browser's pull-to-refresh, which
  this app doesn't need.
- **Width:** a page never scrolls sideways at 375px. Wide tables scroll in their own
  `overflow-x-auto` box, and that box is `relative`: an absolutely positioned child (an
  `sr-only` caption or "Actions" header) with no positioned ancestor inside the box escapes
  its clipping and stretches the page. `test/a11y/accessibility.spec.ts` checks every route.
  At 390px nothing a reader needs sits past the right edge either: a table stacks (Component
  behavior › Phones) or fits.
- **Length:** a page runs at most 12 screens at 390×844 and 8 at 1440×900. A list that would
  run longer folds or paginates. The first table, chart or reading starts on the first phone
  screen. A reading is a `TerminalFigure` with a value or a `TerminalBar` with one (each
  carries `data-reading`): a page that opens with readout tiles or share bars opens with
  data. A page with none of the three (the index of theses, a filter that matches nothing)
  has nothing to put first, so the rule passes it.
  The same sweep measures both, and the 390px half of Width, against the same baseline.
- **Safe areas:** anything pinned to a viewport edge uses the safe-area utilities
  (`bottom-safe`, `right-safe`) so it clears the iOS home bar and the notch in landscape.
  The `viewport-fit=cover` meta in `nuxt.config.ts` is what makes those insets non-zero.
- **Target size:** two floors, because one number can't serve both a mouse and a thumb.
  - 24x24px everywhere (WCAG 2.5.8, AA). NuxtUI's `sm` and `md` sizes clear this on their
    own. `size="xs"` doesn't reliably, so it is for dense desktop chrome only.
  - 44x44px on coarse pointers. Apply the `min-touch` utility, scoped to
    `@media (pointer: coarse)`, so the thumb gets its target without inflating the
    mouse-driven UI, whose 29-33px controls are the density this system is for.

  Every icon-only control gets `min-touch`, and `design:check` enforces it, because an
  icon-only button ends up smallest and is hardest to spot by eye. Anything pinned to a
  viewport edge or acting as a primary mobile action gets it too.

  Links inside a table clear the 24px floor with vertical padding instead of bigger type:
  `TerminalTable` gives every inline `td`/`th` link `py-1.5`, and an inline box spends that
  padding outside the line, so rows keep their density. A link that is a flex item or
  `inline-flex` carries `min-h-6` itself.
- **Motion:** `prefers-reduced-motion` is honored globally in `main.css` (see Motion). No
  component should re-implement it.

---

## Compiling to NuxtUI v4

`/design-sync` maps the sections above onto the two generated files:

| This file | Destination |
|---|---|
| Primary ramp | `main.css` → `@theme static` → `--color-iris-*` (all 11 shades required) |
| Semantic assignments | `app.config.ts` → `ui.colors` |
| Primary shade choice | `main.css` → `:root`/`.dark` → `--ui-primary` |
| Families + scale | `main.css` → `@theme static` → `--font-*`, `--text-*` |
| Base type rules | `main.css` → `@layer base` |
| Radius, container | `main.css` → `:root` → `--ui-radius`, `--ui-container` |
| Component behavior | `app.config.ts` → per-component `slots` / `defaultVariants` |
| Safe-area utilities | `main.css` → `@utility bottom-safe` / `right-safe` |
| Touch-target floor | `main.css` → `@utility min-touch` |
| Semantic shade choices | `main.css` → `:root`/`.dark` → `--ui-primary` … `--ui-error` |

The Brand mark section compiles through a second pipeline:

| This file | Destination | Run by |
|---|---|---|
| Brand mark › Construction | `app/components/Brand/Logo.vue` | `/logo-sync` |
| Brand mark › Color roles | `public/favicon.svg`, `apple-touch-icon.png`, `og.png` | `bun run brand:generate` |

Four rules land outside the generated files, because no CSS variable can express them:
`<html lang>` and `viewport-fit=cover` live in `app.head` in `nuxt.config.ts`, the dark-first
fallback lives in `colorMode` there, and the skip link lives in `app/layouts/default.vue`.
`/design-sync` doesn't own those, so leave them alone.

Verify the result at `/design-system` in dev, which shows every token and component state on
one page in both color modes.
