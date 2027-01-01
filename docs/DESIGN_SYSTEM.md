# SheetProof Design System

Visual tokens, elevation hierarchy, typography, layout rhythm, and component contracts for the SheetProof web application (`web/`).

## 1. Aesthetic Direction — Sage & Emerald Editorial (v6)

SheetProof balances the quiet authority of an audit ledger with the density of a read-only SQL workbench:

- **Forest-Slate Crisp White (Light)**: Pure white canvas (`#FFFFFF`) paired with a subtle forest-slate ink and hairline cast (`#10201C`, `#4A5C57`, `#DCE4E1`) so neutrals harmonize naturally with Mist Sage (`#EFF6F3`) and Deep Forest Teal (`#0F6B5B`).
- **4-Level Obsidian Graphite (Dark)**: Distinct non-black surface ladder (`L0` sidebar → `L1` canvas → `L2` card → `L3` elevated overlay → `L4` recessed control) so dialogs, dropdowns, and popovers separate clearly from cards without heavy glows or pitch-black halation.
- **Unified Primary CTA**: Solid forest-ink pill buttons (`#10201C` Light / `#F4F6F5` Dark) mark the single committed action per view. Color is reserved for brand accents and semantic data states.
- **Visual honesty**: Zero paper-grain overlays, zero fake streaming tokens, zero decorative sparkles, and zero hidden hover-only trap warnings.

## 2. Color Tokens & Verified WCAG AA+ Contrast

Tokens are defined in `web/src/globals.css` (`:root` and `.dark`) and shared across Tailwind v4 utilities, CodeMirror 6 (`--cm-*`), and thin neutral scrollbars (`--scrollbar-*`).

### Surface Ladder

| Level | Role | CSS Token | Light (Forest-Slate White) | Dark (Obsidian Graphite) |
| :--- | :--- | :--- | :--- | :--- |
| L0 | Left navigation rail | `--bg-sidebar` | `#F6F8F7` | `#0C0E10` |
| L1 | Primary reading canvas | `--bg-canvas` | `#FFFFFF` | `#111316` |
| L1.5 | Alternating bands, Proof pane, table headers | `--bg-surface-subtle` | `#F8FAF9` | `#14171B` |
| L2 | Cards, composer, SQL editor, documents | `--bg-surface` | `#FFFFFF` | `#171A1E` |
| L3 | Dialogs, popovers, dropdown menus, drawers | `--bg-surface-elevated` | `#FFFFFF` | `#1E2228` |
| L4 | Segmented tracks, recessed inputs, hover fills | `--bg-recessed` | `#EFF3F1` | `#252A32` |
| Code | Markdown fenced & inline code blocks | `--bg-code` | `#F4F7F6` | `#14171C` |
| Focal | Mist Sage showcase frames & starter cards | `--bg-warm-tint` | `#EFF6F3` | `#13231F` |
| Focal+ | Nested emphasis inside Mist Sage surfaces | `--bg-focal-strong` | `#E0EFE9` | `#19302A` |

### Ink & Borders (3 Tiers Each)

| Role | CSS Token | Light | Contrast (Canvas / Recessed) | Dark | Contrast (Canvas / Recessed) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Primary Ink | `--ink-primary` | `#10201C` | `16.9:1` / `15.1:1` | `#F4F6F5` | `17.1:1` / `13.3:1` |
| Muted Ink | `--ink-muted` | `#4A5C57` | `7.1:1` / `6.3:1` | `#A6B0AD` | `8.4:1` / `6.5:1` |
| Subtle Ink | `--ink-subtle` | `#5C6E69` | `5.4:1` / `4.8:1` | `#8C9895` | `6.2:1` / `4.8:1` |
| Subtle Border | `--border-subtle` | `#EBF0EE` | — | `#20242B` | — |
| Hairline Border | `--border-hairline` | `#DCE4E1` | — | `#2C313A` | — |
| Strong Border | `--border-strong` | `#C2CFCA` | — | `#3B424E` | — |

### Actions, Brand Accent & Semantic Data-Viz

| Role | CSS Token | Light | Dark | Usage |
| :--- | :--- | :--- | :--- | :--- |
| Primary CTA | `--cta-primary` / `--cta-primary-fg` | `#10201C` / `#FFFFFF` | `#F4F6F5` / `#111316` | Send, Run SQL, Create workspace, Load demo, Back to Q&A |
| Brand Accent | `--brand-accent` | `#0F6B5B` | `#34D399` | Italic serif accents, focus rings, active underlines, links |
| Verified / Correct | `--status-verified` | `#0D7A5F` (bg `#ECFDF5`) | `#34D399` (bg `#0F2922`) | Consensus verified, 100% pass bars, live ready dots |
| Info / Precision | `--status-info` | `#2563EB` (bg `#EFF6FF`) | `#60A5FA` (bg `#132038`) | Precision series, SQL keywords, rulebook indicators |
| Warning / Abstain | `--status-warning` | `#C26B0A` (bg `#FEF7EC`) | `#FBBF24` (bg `#281F12`) | Ambiguous status rows, abstentions, Attention traps |
| Danger / Wrong | `--status-danger` | `#DC2626` (bg `#FEF2F2`) | `#F87171` (bg `#2A1718`) | Action-required traps, wrong outcomes, destructive actions |

### CodeMirror 6 Syntax Tokens

Mapped automatically in `sql-editor.tsx` via CSS variables: `--cm-keyword` (Cobalt), `--cm-string` (Emerald), `--cm-number` (Amber), `--cm-fn` (Teal), `--cm-comment` (Slate), `--cm-operator` (Muted Ink), `--cm-selection` (`#DBEEE8` Light / `#1A3A32` Dark).

## 3. Typography & Vietnamese Diacritics Discipline

Fonts load from Google Fonts in `web/index.html` (`latin` + `vietnamese` subsets):

- **`Newsreader` (Display Serif, 400–600, normal & italic)**: Wordmark, hero titles, section headings, document headings, and dialog titles. Italicize at most **one anchor word** per hero heading in `text-brand-accent`.
- **`Inter` (UI Sans, 400–700)**: Navigation, controls, body prose, tables, and **large KPI / `AnswerHero` figures** (`tabular-nums`).
- **`JetBrains Mono` (Monospace, 400–600)**: SQL queries, table/column identifiers, provenance (`__source_row`), SHA-256 hashes, compact telemetry tags, and dense numeric table cells.

**Bilingual & Vietnamese rules:**
- Use `leading-[1.55]` to `leading-[1.7]` on body prose and Markdown documents so stacked Vietnamese diacritics (e.g. `ế`, `ộ`, `ử`, `ẵ`) never clip or crowd.
- Always guard `Enter` submit handlers against IME composition (`!e.nativeEvent.isComposing && e.keyCode !== 229`) for Telex/VNI typing.
- Keep UI chrome crisp English; preserve source spreadsheet column names, values, and rulebook text verbatim.

## 4. Spacing Scale & Layout Grid

- **Base unit**: `4px` (`4 / 8 / 12 / 16 / 20 / 24 / 32 / 48 / 64 / 80px`).
- **Sidebar**: `240px` expanded (`w-60`), `56px` collapsed rail (`w-14`), mobile drawer below `lg` (`1024px`).
- **Page containers**:
  - Intro Scene 2 (`#how-it-works`): full-width alternating bands (`bg-canvas` ↔ `bg-surface-subtle border-y border-subtle-border`) wrapping inner `max-w-5xl` (`px-6 sm:px-10`). Never use negative horizontal margins.
  - Data Audit (`/workspaces/:id`): `max-w-6xl` (`px-4 sm:px-6 lg:px-8`).
  - Document prose (`RulebookViewer`): `max-w-[68ch]` with optional sticky right `"On this page"` TOC (`220px` at `lg:`).
  - Ask & SQL: viewport-locked split panes (`h-dvh`) with independent scroll regions.

## 5. Radius Scale & Component Heights

| Token / Class | Value | Component Role |
| :--- | :--- | :--- |
| `rounded-sm` | `~5px` | Inline code chips, micro indicators |
| `rounded-md` | `~6px` | Inner switcher active buttons, schema type badges |
| `rounded-lg` | `8px` | Recessed inputs, filter chips, sidebar rows, fenced code blocks, popovers |
| `rounded-xl` | `12px` | Suggestion cards, callout banners, alert rows |
| `rounded-2xl` | `16px` | Composer, primary cards, trap cards, schema cards, document cards, dialogs |
| `rounded-3xl` | `24px` | Mist Sage hero showcase frame & closing banner |
| `rounded-full` | `9999px` | Primary CTA pills, topbar `Ask | Data | SQL` pill, icon action buttons, progress bars |

**Standard heights:**
- `28px` (`h-7`): compact toolbar buttons, SQL search input, `Run` button.
- `32px` (`h-8`): standard form inputs, composer icon/send buttons, circular header toggles.
- `36px` (`h-9`): dialog text inputs and primary modal actions.
- `48px` (`h-12`): app topbar & mobile header.
- `56px` (`h-14`): Intro Scene 2 sticky header.
- Touch viewports (`< 768px`): ensure primary interactive controls meet comfortable tap ergonomics (`>= 36–44px` hit area).

## 6. Elevation & Shadow Budget

Use only the 4 semantic tokens in `web/src/globals.css` — avoid ad-hoc Tailwind `shadow-xs/sm/md/lg` utilities on app chrome:

- **Level 0 (Flat)**: Default layout, sidebar, tables, and Intro pipeline/architecture sections separated by 1px `--border-hairline` / `--border-subtle` rules.
- **Level 1 (`--shadow-pill`, `--shadow-card`)**: Active segmented indicators and flat resting cards.
- **Level 2 (`--shadow-composer`, `--shadow-popover`)**: Focused prompt composer, elevated L3 dialogs, dropdowns, popovers, and mobile drawers.

## 7. Motion Guardrails (`motion/react`)

All primitives live in `web/src/lib/motion.ts` (`EDITORIAL_EASE = [0.22, 1, 0.36, 1]`, spring `{ stiffness: 360, damping: 32, mass: 0.9 }`) wrapped in `<MotionConfig reducedMotion="user">`.

- **Approved**: Shared `layoutId` pills/underlines (`Ask | Data | SQL`, `Data Traps | Documents | Schema`, `SQL Proof | Consensus & Rules`, `Fast | Deep`), whisper-light Home-only corner contour drift & pointer parallax, static benchmark bar/gauge entrances, waiting step shimmer, and `AnimatePresence` accordions/upload rows.
- **Avoided**: Per-cell table animations, live-answer typewriters, and width transitions while dragging the split-pane resize handle.

### Interactive Contracts (v5.2–v6)
- **Architectural Ledger Grid (`.sp-ledger-grid`)**: Pure CSS 32px radial-masked grid shared lightly behind Scene 1 and prominently behind Scene 2's hero lockup so scrolling between scenes feels continuous.
- **Lazy Visualization Chunk (`vendor-charts` + `<ResultChart />`)**: `recharts` v3 is strictly isolated in a lazy-loaded `vendor-charts` chunk (0 `modulepreload` on `/`). Shared `<ResultChart />` maps series to `--status-verified`, `--status-info`, and `--status-warning` with L3 hover tooltips. Powers Scene 2 Benchmarks, SQL Playground `Results | Chart`, and Ask Proof Inspector `Table | Chart`.
- **Modular Scene 2 Interactive Showcase (`web/src/components/home/intro/*`)**: Composes `IntroHeader`, `IntroHeroStage` (inline clickable capability pills + 3-tab live preview with Guard 2 AST demo), `IntroFlowDiagram` (Hub-and-Spoke beams + explicit `Pause` control), `IntroBenchmarks`, `IntroArchitectureBento` (2-col cropped UI/API previews), and `IntroClosingCta`.
- **Global Command Palette (`⌘/Ctrl+K`)**: Zero-dependency L3 `Dialog` (`command-palette.tsx`) for instant workspace switching, actions, Scene 2 overview, local profile, theme toggling, and engine switching.

### v6.4.1 Style Harmony Refinements
- **GPU-only Scene 1 ↔ Scene 2 Transition**: `HomeIntroScene` renders as a `fixed inset-0 z-30` overlay translating purely on `transform` (`translate3d`). Sidebar `<aside>` never changes `width` during scene switches, preventing full-page layout reflow and Recharts resize jitter. `HomeAmbientBackdrop` pauses when covered, `IntroFlowDiagram` beams animate only while in view, and `IntroBenchmarks` bars animate strictly via GPU `scaleX`.
- **Single-Column Horizontal-Tab Footerless `SettingsDialog` (`settings-dialog.tsx`)**: Unified with every other SheetProof dialog (`sm:max-w-lg`, natural `h-auto` height, top-anchored `top-[10vh] sm:top-[14vh] translate-y-0` so the header and tab bar stay fixed vertically across tabs), horizontal underline tabs (`General`, `Engine & AI`, `System`) gliding smoothly via `layout="position"` + `EDITORIAL_EASE`, full-width `divide-y` rows with selective `<InfoHint />` explanations, and no footer `Done` button (changes apply immediately).
- **Standalone Local `AccountDialog` (`account-dialog.tsx`)**: Clicking the sidebar profile row or collapsed avatar opens a dedicated local-only profile dialog (editable display name/role synced via `useLocalProfile()`, storage estimate, BYOK session status, and UI layout reset) — zero fake auth or billing.
- **OS-Aware Hover/Focus Shortcut Hints (`web/src/lib/shortcuts.ts`)**: Keep primary surfaces free of always-visible keycap noise. `<kbd>⌘K</kbd>`/`Ctrl+K` reveals on hover/`focus-visible` in the sidebar, `Run` shows its OS-aware shortcut (`⌘↵`/`Ctrl+Enter`) via tooltip, and the Command Palette displays right-aligned OS-aware keycaps.
- **Unified `/data` Cohesion (`Data Traps`, `Documents`, `Schema`)**: All 3 tabs share flat unboxed toolbars and flat `rounded-xl border border-hairline bg-surface` content cards (no shadow wrappers or pink stat pills). `TrapAuditPanel` eliminates dot soup via `<SegmentedControl variant="compact" />` filtering, dotless semantic group headings, and dotless rows with `trap.code` on its own quiet mono line (dots reserved solely for `STATUS_FINGERPRINTS` `Classification`). `SchemaTablesPanel` pairs a `260px` Table Directory with a clean Inspector featuring dotless mono SQL types, uniform single-line `Sample values`, and a matching `Query table ↗` action.
- **Answer-First Quiet `Ask` Feed & Floating Translucent Composer**: Completed turns collapse verification metadata into a borderless muted trigger (`✓ Verified · 2/2 · 3.88s ⌄`); short string answers (`<= 60` chars) render boldly (`text-lg font-semibold`); the action bar (`SQL Proof`, icon-only `Copy` with tooltip, `Open in SQL`, rule count) uses quiet borderless buttons softened to `opacity-65` on unselected older turns. The composer sits `sticky bottom-0` inside the same scroll container as the feed (exact left/right pixel alignment in both split and full-width views) with a `from-canvas` gradient scrim and `bg-surface/92 backdrop-blur-md` card so scrolled messages soften behind it. `ProofInspector` keeps its top summary flat (`border-b`) so `SQL` and `Evidence` are the only 2 bordered cards.
- **Accessibility Baseline (WCAG AA)**: Skip-to-content link targeting `#main-content`, dynamic per-route `document.title`, `scope="col"` on every table header, `>= 24×24px` minimum target sizes, ARIA `role="separator"` window splitters, `<Dialog>` focus-trapped mobile drawers, and no conflicting `aria-pressed` on label-toggling Pause/Play controls.
- **Theme Synchronization**: `useThemePreference()` in `web/src/lib/theme.ts` uses `useSyncExternalStore` over a shared module cache so same-tab toggles (e.g., Scene 2 Sun/Moon ↔ Scene 1 Settings) stay immediately in sync alongside `prefers-color-scheme` and cross-tab `storage` events.
- **Hover-Arrow Panel Toggles**: Expanded sidebar, SQL schema, and Proof Pane buttons use `<PanelToggleIcon side="left|right" open={boolean} />` — arrowless `<PanelLeft />` / `<PanelRight />` at rest, crossfading to directional open/close icons on hover or keyboard focus (`⌘/Ctrl+B` toggles the left sidebar). Collapsed rail keeps `<SheetProofLogo />` → `<PanelLeftOpen />`.
- **2-Tier `<SegmentedControl />` Grammar**: Every segmented switch uses the shared spring-animated `<SegmentedControl />` (`EDITORIAL_SPRING` + scoped `layoutId`).
  - `variant="pill"` (`rounded-full` track + `rounded-full` thumb): global navigation & session/user modes (`Ask | Data | SQL`, `Showcase | Pipeline | Benchmarks | Architecture`, `Fast | Deep` everywhere including Settings, `Light | Dark | System`, `Server | Browser Wasm`, `Gemini | OpenRouter | Custom`).
  - `variant="compact"` (`rounded-lg` track + `rounded-md` thumb): dense inline view toggles inside panels/toolbars (`Main tables | Excluded rows`, `[Grid | List]`, `Rulebook | Notes`, `Formatted | Raw`, `Table | Chart`, `Bar | Line`, `Outcomes | Precision | Table`, `Ask & SQL Proof | Data Traps | SQL Sandbox`).
- **Unified L3 Dialog Anatomy**: All `<DialogContent>` instances share `bg-popover` (`--bg-surface-elevated`: `#1E2228` Dark) flat interiors with `--shadow-popover`, `px-5 py-3.5` serif headers, symmetric `top-3.5 right-4` close buttons, hairline section dividers (zero box-in-box nesting), `bg-surface-subtle` footers, `rounded-full` primary CTAs (`bg-cta`), and `outline rounded-full bg-surface` Cancel buttons. `SettingsDialog` follows this exact anatomy while presenting the calm subtitle, semantic status pill, mono model chip, and `"{N} active"` readout.
- **Unified Form Input Grammar**: All dialog and popover text/date inputs and textareas share `rounded-lg border border-hairline bg-surface-subtle focus:border-brand-accent/60 focus:bg-surface focus:ring-2 focus:ring-ring/20`.
- **Unified Audit Tab Toolbars**: `Data Traps`, `Documents`, and `Schema` share flat unboxed toolbars above `rounded-xl border border-hairline bg-surface` content cards so tab switches feel cohesive.
- **Custom Workspace Switcher (`<WorkspaceSwitcherDropdown />`)**: Replaces OS-native `<select>` in Home and Ask composers with a themed L3 dropdown menu showing active checks and semantic trap counts.
- **Locked SQL Split Layout**: In full-viewport `/sql`, `EvidenceTable` uses `fillHeight` (`min-h-0 flex-1 overflow-auto` + pinned bottom bar) side-by-side with an independent-scroll `Columns` quick-stats drawer (`pinned header` + clickable insert-to-editor stat cards), preventing vertical voids.
- **Single-Row Proof Inspector (`h-11`) & Italic `NULL`**: `ProofInspector` scopes its `layoutId` underline per instance (mounting mobile lazily to avoid flicker/vanishing underlines), uses a single `h-11` header matching SQL Playground, and highlights SQL via `--cm-*` tokens. `EvidenceTable` renders SQL nulls as italic mono `NULL`.
- **Monochrome Ecosystem Icons (`brand-icons.tsx`)**: Zero-dependency `currentColor` inline SVGs (`DuckDbIcon`, `WebAssemblyIcon`, `PythonIcon`, `GeminiMarkIcon`, `GitHubMarkIcon`) are used exclusively in Scene 2 Intro, `SettingsDialog`, and GitHub links — never in core Ask/Data/SQL toolbars so semantic audit colors retain full signal value.

## 8. Do's and Don'ts

### Do
- Use `--ink-subtle` (never ad-hoc `text-ink-muted/40..75` alpha hacks) so muted metadata and placeholders remain WCAG AA+ on canvas, subtle, elevated, and recessed fills.
- Use `bg-surface-elevated` (`L3`) with `--shadow-popover` for every floating overlay so Dark Mode layers separate clearly above `bg-surface` (`L2`) cards.
- Keep primary action buttons in `--cta-primary` (solid Forest Ink pill) and reserve `--status-verified` Emerald for verification meaning and data charts.
- Separate table rows with horizontal `--border-subtle` hairlines and right-align `tabular-nums` numeric columns.
- Highlight only anomalous or non-100% rows (`bg-warning-bg` / `bg-danger-bg`) so users spot problems immediately.
- Use `--bg-code` for Markdown code blocks and inline code references inside `RulebookViewer`.

### Don't
- Don't fill primary buttons with bright teal or emerald — it collides with `Verified` badges and data-viz bars.
- Don't use pure `#000000` dark canvas or neutral greys that clash with the Forest-Slate cast.
- Don't add vertical gridlines to analytical tables or heavy drop shadows to resting cards.
- Don't render OS-native `<select>` popups inside composers or full-color third-party logos inside core Ask/Data/SQL toolbars.
- Don't introduce arbitrary radii (`rounded-[5px]`, `rounded-[2px]`) when standard scale tokens fit.
- Don't place heavy monospace styling on large hero KPI numbers — use `Inter` `tabular-nums`.
- Don't use negative horizontal margins to build full-bleed bands inside scroll containers.
