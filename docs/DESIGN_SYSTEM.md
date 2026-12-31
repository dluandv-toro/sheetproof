# SheetProof Design System

Visual tokens, typography, bilingual data conventions, and motion guidelines for the SheetProof web application (`web/`).

## Aesthetic Direction — Sage & Emerald Editorial (v5)

SheetProof pairs the clarity of a crisp analytical workbench with the typographic restraint of an audit ledger:

- **Crisp canvas & clear elevation**: Pure white (`#FFFFFF`) in Light mode and obsidian graphite (`#111214`) in Dark mode, with a quiet left sidebar (`#F7F7F5` / `#0C0D0F`) and subtle secondary panes (`#FAFAFA` / `#141619`). No paper-grain noise overlays.
- **Unified Ink Black primary CTAs**: Every primary action (`Send`, `Run Ctrl/⌘↵`, `Create workspace`, `Load Demo Retail Ledger`, `Back to Q&A`) uses solid Ink Black (`#141413` Light / `#F4F4F5` Dark) pills, reserving color strictly for brand accents and semantic data states.
- **Signature Mist Sage focal surfaces**: Key showcase cards (Hero verification gauge frame, empty-state demo card, closing banner) use soft Mist Sage (`#EFF6F3` Light / `#13231F` Dark) paired with Deep Forest Teal (`#0F6B5B` / `#34D399`).
- **Story-driven data visualization**: Highlight only non-100% or anomalous rows with gentle semantic washes (`bg-warning-bg` / `bg-danger-bg`), keep clean horizontal bars (`Emerald` correct, `Cobalt` precision, `Amber` abstain, `Crimson` wrong), and avoid heavy vertical table gridlines.
- **Unified radius hierarchy**: `rounded-2xl` primary cards/dialogs, `rounded-xl` suggestion tiles/banners, `rounded-lg` recessed inputs/chips/nav rows, `rounded-full` primary CTAs and topbar view pill.

## Color Tokens & WCAG AA Contrast

Tokens live in `web/src/globals.css` (`:root` and `.dark`) and drive Tailwind utilities, CodeMirror 6 (`--cm-*`), and thin neutral scrollbars (`--scrollbar-*`).

| Role | CSS Token | Light (Crisp White) | Dark (Obsidian Graphite) |
| :--- | :--- | :--- | :--- |
| Canvas | `--bg-canvas` | `#FFFFFF` | `#111214` |
| Sidebar | `--bg-sidebar` | `#F7F7F5` | `#0C0D0F` |
| Surface | `--bg-surface` | `#FFFFFF` | `#181A1D` |
| Surface Subtle | `--bg-surface-subtle` | `#FAFAF9` | `#141619` |
| Recessed | `--bg-recessed` | `#F3F3F0` | `#22252A` |
| Signature Focal Tint | `--bg-warm-tint` | `#EFF6F3` | `#13231F` |
| Primary Ink | `--ink-primary` | `#111111` | `#F4F4F5` |
| Muted Ink | `--ink-muted` | `#5E5E5A` | `#A1A1AA` |
| Hairline Border | `--border-hairline` | `#E6E5E1` | `#2B2F36` |
| Subtle Border | `--border-subtle` | `#EFEEE9` | `#202329` |
| Primary CTA (Ink Black) | `--cta-primary` | `#141413` (fg `#FFFFFF`) | `#F4F4F5` (fg `#111214`) |
| Brand Accent (Forest Teal) | `--brand-accent` | `#0F6B5B` (fg `#FFFFFF`) | `#34D399` (fg `#0A1A15`) |
| Verified / Correct (Emerald) | `--status-verified` | `#0D7A5F` (bg `#ECFDF5`) | `#34D399` (bg `#0F2922`) |
| Info / Precision (Cobalt) | `--status-info` | `#2563EB` (bg `#EFF6FF`) | `#60A5FA` (bg `#132038`) |
| Warning / Abstain (Amber) | `--status-warning` | `#C26B0A` (bg `#FEF7EC`) | `#FBBF24` (bg `#281F12`) |
| Danger / Wrong (Crimson) | `--status-danger` | `#DC2626` (bg `#FEF2F2`) | `#F87171` (bg `#2A1718`) |

## Typography (Google Fonts via `web/index.html`, `vietnamese` + `latin`)

- **Display Serif**: `Newsreader` (`400`, `500`, `600`, normal & italic) — wordmark, hero headings, section titles, and dialog titles. Italicize at most one anchor word per hero heading in `text-brand-accent`.
- **UI Sans**: `Inter` (`400`, `500`, `600`, `700`) — navigation, prose, controls, tables, and **large KPI / `AnswerHero` numeric figures** (`tabular-nums`).
- **Monospace**: `JetBrains Mono` (`400`, `500`, `600`) — strictly for SQL queries, identifiers, provenance (`__source_row`), SHA-256 hashes, compact telemetry pills, and dense tabular cells.

## Motion Guardrails (`motion/react`)

All motion primitives live in `web/src/lib/motion.ts` (`EDITORIAL_EASE = [0.22, 1, 0.36, 1]`, spring `{ stiffness: 360, damping: 32, mass: 0.9 }`) wrapped in `<MotionConfig reducedMotion="user">`.

- **Approved**: Shared `layoutId` pills/underlines (`Ask | Data | SQL`, `Data Traps | Documents | Schema`, `SQL Proof | Consensus & Rules`, `Fast | Deep`), whisper-light Home-only corner contour drift & pointer parallax, GPU width/segment transitions for static benchmark charts, Hero gauge tick reveal, waiting step shimmer, and `AnimatePresence` accordions/upload rows.
- **Avoided**: Per-cell table animations, live-answer typewriters, and width transitions while dragging the split-pane resize handle.
