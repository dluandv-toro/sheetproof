# SheetProof — Design System, Frontend Stack & Motion Guardrails (`v3.1`)

> Source of truth for the **SheetProof** frontend (`web/`). Every UI session must follow the locked stack, Warm Parchment / Warm Espresso palettes, paper-grain texture, typography, English UI microcopy (with native Vietnamese data/IME/dictation support), and motion guardrails defined below.

---

## 1. Frontend Stack & Conventions (Locked)

| Area | Required Choice | Disallowed |
| :--- | :--- | :--- |
| **Node runtime** | `fnm` (`v26.15.1` local default) | Unmanaged global Node |
| **Package manager** | **`pnpm`** (`>= 12`) | `npm`, `yarn` |
| **Framework** | **Next.js 16 (App Router `src/app/`, `cacheComponents: true`)** + **TypeScript strict** | Pages Router (`pages/`) |
| **Styling & UI** | **Tailwind CSS v4** + **`shadcn/ui` v4 (`@base-ui/react`)** + **`lucide-react`** | Emoji structural icons, `asChild` prop |
| **Motion** | **`motion`** (`motion/react`), wrapped in `<MotionConfig reducedMotion="user">` + `<LayoutGroup>` | Multiple animation libraries, per-cell table animation |
| **Lint & Format** | **`Biome`** (`web/biome.json`) | `ESLint`, `Prettier` |
| **Data Table** | **`@tanstack/react-table` v9** on semantic `<table>` elements | Div grids impersonating tables |
| **SQL Editor** | **CodeMirror 6 modular** (`@codemirror/*`) inside client `<SqlEditor />` (`ssr: false`) | Monaco Editor |
| **Markdown** | **`react-markdown`** + **`remark-gfm`** (read-only rulebooks) | `dangerouslySetInnerHTML` |
| **API Proxy** | `rewrites` in `web/next.config.ts`: `/api/:path*` → `${BACKEND_URL ?? "http://127.0.0.1:8000"}/api/:path*` (`proxyTimeout: 300_000`, `proxyClientMaxBodySize: "60mb"`, `allowedDevOrigins: ["127.0.0.1"]`) | Hardcoded `localhost:8000` browser calls |

### Standard Verification Commands (`web/`)
```bash
fnm exec --using=default pnpm test
fnm exec --using=default pnpm biome check .
fnm exec --using=default pnpm typecheck
fnm exec --using=default pnpm build
```

---

## 2. Aesthetic Direction: Warm Parchment & Espresso (v3.1)

SheetProof pairs the warmth and restraint of an editorial ledger with the rigor of a read-only SQL audit bench:

- **Tactile paper grain**: A whisper-quiet `.sp-paper-grain` SVG noise overlay (`opacity: 0.025` Light / `0.032` Dark, `pointer-events: none`, `z-35`) sits across both canvas and sidebar without blocking interactions. No graph-paper grid overlays or 4-pointed star sparkles.
- **Restrained editorial cues**: Non-pill eyebrows (tiny dot + tracked label, zero border/fill pill), flat `rounded-md` filter chips and schema dtype badges, pill primary CTAs (`rounded-full`), and two thin corner topographic contour clusters reserved exclusively for Home `/`.
- **Two first-class modes**:
  - **Light Mode — Warm Parchment** (`#F6F2E9` canvas, `#F0EAE0` sidebar, `#FCFAF6` surface)
  - **Dark Mode — Warm Espresso** (`#1C1916` canvas, `#171512` sidebar, `#24211D` surface)
- **Strict visual honesty**: No purple SaaS gradients, no glassmorphic blur soup, no fake streaming tokens, and no hidden hover-only trap warnings.

---

## 3. Color Tokens & Verified WCAG Contrast (`>= 5.2:1`)

All tokens live in `web/src/app/globals.css` (`:root` and `.dark`) and drive Tailwind utilities, CodeMirror 6 (`--cm-*`), and thin warm scrollbars (`--scrollbar-*`).

| Role | CSS Token | Light (Warm Parchment) | Dark (Warm Espresso) | Light / Dark Contrast |
| :--- | :--- | :--- | :--- | :--- |
| **Canvas** | `--bg-canvas` | `#F6F2E9` | `#1C1916` | — |
| **Sidebar** | `--bg-sidebar` | `#F0EAE0` | `#171512` | — |
| **Surface** | `--bg-surface` | `#FCFAF6` | `#24211D` | — |
| **Surface Subtle** | `--bg-surface-subtle` | `#F3EEE4` | `#201D1A` | — |
| **Recessed** | `--bg-recessed` | `#EAE3D7` | `#2D2924` | — |
| **Warm Tint** | `--bg-warm-tint` | `#F4E7DC` | `#2F2620` | — |
| **Primary Ink** | `--ink-primary` | `#1F1B18` | `#F2ECE3` | `15.8:1` / `13.6:1` |
| **Muted Ink** | `--ink-muted` | `#665E55` | `#A39A90` | `5.9:1` / `6.0:1` |
| **Hairline Border** | `--border-hairline` | `#E2DAD0` | `#35302A` | — |
| **Subtle Border** | `--border-subtle` | `#EAE3DA` | `#2C2722` | — |
| **Brand Accent (Terracotta)** | `--brand-accent` | `#9A4A2E` (fg `#FCFAF6`) | `#D68A67` (fg `#1C1916`) | `6.0:1` / `6.0:1` |
| **Verified / Run (Moss/Olive)** | `--status-verified` | `#566B54` (fg `#FFFFFF`, bg `#EEF2EC`) | `#7E9A7A` (fg `#141913`, bg `#1E261D`) | `5.8:1` / `5.8:1` |
| **Warning** | `--status-warning` | `#9A5216` (bg `#FBF3E6`, border `#E9CFA8`) | `#E4B168` (bg `#2A2217`, border `#534024`) | `5.6:1` / `8.1:1` |
| **Danger** | `--status-danger` | `#A5322A` (fg `#FFFFFF`, bg `#FBEDEB`) | `#E28078` (fg `#1F0E0D`, bg `#2D1C1B`) | `6.0:1` / `5.9:1` |
| **Info** | `--status-info` | `#375A7F` (bg `#EDF2F7`, border `#C6D6E6`) | `#8BB0D6` (bg `#1B222B`, border `#2E3F54`) | `6.9:1` / `7.2:1` |

---

## 4. Typography (`next/font/google`, `subsets: ["vietnamese", "latin"]`)

- **Display / Editorial Serif**: **`Newsreader`** (`400`, `500`, `600`, `normal` & `italic`, `--font-display` → `font-serif`). Used for the `SheetProof` wordmark, Home hero `<h1>` (with italic accent word), Scene 2 section headings, modal titles, and empty-state headlines.
- **UI Sans**: **`Inter`** (`400`, `500`, `600`, `700`, `--font-sans` → `font-sans`). Used for navigation, controls, prose, tables, and trap descriptions.
- **Code / Numbers / Dates**: **`JetBrains Mono`** (`400`, `500`, `600`, `--font-mono` → `font-mono`). Reserved strictly for SQL, identifiers, provenance (`__source_row`), timestamps, and `tabular-nums` numeric columns.

---

## 5. English UI Chrome & Bilingual Data Integrity

All UI chrome runs in English (`<html lang="en">`) with **`en-US` number formatting** (`19,773`, `12.5%`) and **ISO dates (`YYYY-MM-DD`)**:

| Backend Value | UI Label |
| :--- | :--- |
| `answered` | **Verified** |
| `abstain` (`conflicting` / `empty_result` / `insufficient_samples` / `timeout`) | **No consensus** / **No matching data found** / **Insufficient valid runs** / **Insufficient runs due to timeout** |
| `unanswerable` | **Insufficient data** |
| `error` | **Query failed** |
| `high` / `warning` / `info` | **Action required** / **Attention** / **Info** |
| `mode: "fast"` / `"thorough"` | **Fast** / **Deep** |
| `completed` / `ambiguous` / `cancelled` / `returned` | **Completed** / **Ambiguous — verify** / **Cancelled** / **Returned** |
| Views / Debt semantic layers | **Views ready** / **Debt ledger** |

### Bilingual Data Rules (Immutable)
- **Zero backend edits for localization**: All 20 `TrapWarning` codes emitted by Python (`src/traps.py`, `src/engine.py`, `src/sqlexec.py`) are rendered into clean English on the frontend via `web/src/lib/traps.ts`.
- **Verbatim data values**: Vietnamese table names, column headers, status labels (e.g., `"đã xong"`, `"Hoàn thành"`), customer names, and product names are never mutated or translated.
- **English suggestion templates**: `web/src/lib/suggestions.ts` generates English prompts quoting the workspace's actual column/status names verbatim (e.g., `How many orders have "Trạng thái" = "Hoàn thành"?`).
- **IME-safe Enter (Telex / VNI)**: Every chat `<textarea>` submits only when `!e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229 && !isComposingRef.current`.
- **Voice Dictation**: `useDictate()` guards React Strict Mode (`unmountedRef.current = false`) and rapid double-clicks (`startingRef`), captures microphone audio with a 36-bar Web Audio API waveform, supports Vietnamese or English transcription, and **never auto-submits**.

---

## 6. Editorial Motion Guardrails (`motion/react`)

All animation tokens live in `web/src/lib/motion.ts` (`EDITORIAL_EASE = [0.22, 1, 0.36, 1]`, gentle spring `{ stiffness: 360, damping: 32, mass: 0.9 }`). Root client shell mounts `<MotionProvider>` (`<MotionConfig reducedMotion="user"><LayoutGroup>{children}</LayoutGroup></MotionConfig>`).

### Approved Motion
- Shared `layoutId` pills/underlines: `Ask | Data | SQL` topbar pill, `Data Traps | Rulebook | Schema` underline, `SQL Proof | Consensus & Rules` underline, and `Fast | Deep` mode toggle pills.
- Home-only ambient backdrop (`HomeAmbientBackdrop`): two thin corner contour SVG clusters (top-right, bottom-left) with `pathLength: 0 → 1` draw, slow breathing drift (`18–24s`), zero-rerender desktop mouse parallax (`useMotionValue` + `useSpring`, `±8px`), and a subtle drifting Terracotta/Moss composer glow. Data / Ask / SQL screens stay ambient-static.
- Home Scene 1 staggered entrance (`opacity` + `y: 10 → 0`).
- Home Scene 2 (`#how-it-works`) 6-curve topographic contour SVG `pathLength: 0 → 1` draw, staggered cards, and static benchmark KPI count-up (`<10ms`, `3,000`, `100%`, `0`).
- Subtle `.sp-step-shimmer` text sheen on the honest waiting step while waiting for LLM responses (paused under reduced motion).
- GPU-composited `scaleX` vote proportion bars inside `Consensus & Rules`.
- `AnimatePresence` for Upload Dialog file rows and Trap Audit accordion disclosures.

### Strictly Forbidden
- **NO** per-cell or per-row animations inside data tables (`EvidenceTable`, `ChatMiniTable`, `StatusFingerprintsTable`, `ExcludedRowsTable`, `GenericSampleTable`, `SchemaTablesPanel`).
- **NO** typewriter effects or rolling counters on live Q&A answers.
- **NO** CSS or Motion transition on split-pane column width while dragging the resize handle.

---

## 7. Release History

- **v1.0**: Initial Paper-Ledger frontend (`web/`), Data-Trap Audit, Q&A Workbench, Read-Only SQL Playground.
- **v1.2 – v1.6**: Collapsible icon-rail sidebar, Claude-inspired split view, Dark Mode, `answer.ts` exhaustive parser, inline mini-tables, grouped traps, resizable split-pane.
- **v2.0 – v2.1**: Persistent `history.jsonl`, UTF-8 BOM CSV export, 2-scene Home stage, Multi-turn context rewrite, honest `abstain_reason`, Voice Dictate (`models/gemini-transcribe-1`) + 36-bar waveform, XHR hairline `2px` upload progress.
- **v3.0** *(Current)*:
  - **Pass A**: Warm Cream Light & Warm Obsidian Dark palettes, `Newsreader + Inter + JetBrains Mono`, pill CTAs, eyebrow chips, contour SVG motif, removal of `.bg-ledger-grid`, plus `allowedDevOrigins: ["127.0.0.1"]`, `dev.sh` `http://localhost:3000`, and `startingRef` mic double-click lock.
  - **Pass B**: Full English UI chrome (`<html lang="en">`), `en-US` numbers + ISO dates, English suggestion templates quoting actual schema values verbatim, deterministic English renderer for all 20 backend trap codes (`web/src/lib/traps.ts`), and zero modifications to `src/` or `tests/`.
  - **Pass C**: Editorial Motion via `motion` (`motion/react`), `<MotionConfig reducedMotion="user">`, shared `layoutId` tabs/toggles, Scene 1/2 choreography + contour `pathLength` draw + static KPI count-up, honest LLM step shimmer, GPU `scaleX` vote bars, and `AnimatePresence` upload rows & trap accordions.
