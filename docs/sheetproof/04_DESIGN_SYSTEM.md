# SheetProof — Design System, Frontend Stack & Motion Guardrails (`v3`)

> Source of truth for the **SheetProof** frontend (`web/`). Every UI session must follow the locked stack, Editorial Warm Cream / Warm Obsidian palettes, typography, English UI microcopy (with native Vietnamese data/IME/dictation support), and motion guardrails defined below.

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

## 2. Aesthetic Direction: Editorial Intelligence (v3.0)

SheetProof pairs the warmth and restraint of an editorial publication with the rigor of a read-only SQL audit bench:

- **No grid backgrounds**: `.bg-ledger-grid` and graph-paper overlays are removed completely in favor of calm flat warm surfaces (`#FAF9F5` Light / `#141413` Dark).
- **Editorial accents**: Pill-shaped primary CTAs (`rounded-full`, Espresso `#4A281A` Light / Terracotta `#D49573` Dark), subtle warm-tinted eyebrow chips (thin dot + short label), and a whisper-quiet inline topographic contour SVG motif on the Home intro stage (`#how-it-works`).
- **Two first-class modes**:
  - **Light Mode — Warm Cream** (CreditLens-inspired paper & espresso tones)
  - **Dark Mode — Warm Obsidian** (Anthropic-inspired obsidian & terracotta tones)
- **Strict visual honesty**: No purple SaaS gradients, no glassmorphic blur soup, no fake streaming tokens, and no hidden hover-only trap warnings.

---

## 3. Color Tokens & Verified WCAG Contrast (`>= 5.8:1`)

All tokens live in `web/src/app/globals.css` (`:root` and `.dark`) and drive Tailwind utilities, CodeMirror 6 (`--cm-*`), and thin warm scrollbars (`--scrollbar-*`).

| Role | CSS Token | Light (Warm Cream) | Dark (Warm Obsidian) | Light / Dark Contrast |
| :--- | :--- | :--- | :--- | :--- |
| **Canvas** | `--bg-canvas` | `#FAF9F5` | `#141413` | — |
| **Surface** | `--bg-surface` | `#FFFFFF` | `#1C1C1A` | — |
| **Surface Subtle** | `--bg-surface-subtle` | `#F6F4EE` | `#181816` | — |
| **Recessed** | `--bg-recessed` | `#F2EDE4` | `#232220` | — |
| **Warm Tint** | `--bg-warm-tint` | `#F7EAE0` | `#27221E` | — |
| **Primary Ink** | `--ink-primary` | `#141413` | `#F2F0EA` | `17.5:1` / `16.2:1` |
| **Muted Ink** | `--ink-muted` | `#5C5852` | `#A39E95` | `6.7:1` / `6.9:1` |
| **Hairline Border** | `--border-hairline` | `#E4DFD6` | `#2E2D2A` | — |
| **Subtle Border** | `--border-subtle` | `#EEEAE2` | `#252421` | — |
| **Brand Accent (CTA)** | `--brand-accent` | `#4A281A` (fg `#FAF9F5`) | `#D49573` (fg `#141413`) | `12.4:1` / `7.3:1` |
| **Verified** | `--status-verified` | `#1E6B52` (fg `#FFFFFF`, bg `#EDF7F2`) | `#6BB597` (fg `#0D1A15`, bg `#15261F`) | `6.4:1` / `7.4:1` |
| **Warning** | `--status-warning` | `#9A4A10` (bg `#FEF6EA`, border `#F2D5A7`) | `#EAB668` (bg `#271F14`, border `#523E1E`) | `5.8:1` / `8.8:1` |
| **Danger** | `--status-danger` | `#A82424` (fg `#FFFFFF`, bg `#FDF2F1`) | `#E5807A` (fg `#1F0C0B`, bg `#2B1918`) | `6.5:1` / `6.1:1` |
| **Info** | `--status-info` | `#2C5282` (bg `#EEF4FA`, border `#C5D8ED`) | `#8BB3DE` (bg `#17202B`, border `#293D54`) | `7.2:1` / `7.5:1` |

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
