# SheetProof Design System

Visual tokens, typography, bilingual data conventions, and motion guidelines for the SheetProof web application (`web/`).

## Aesthetic Direction

SheetProof pairs the warmth and restraint of an editorial ledger with the rigor of a read-only SQL audit workbench:

- **Tactile paper grain**: A subtle `.sp-paper-grain` SVG noise overlay (`opacity: 0.025` Light / `0.032` Dark, `pointer-events: none`) sits across both the canvas and sidebar without blocking clicks.
- **Restrained editorial cues**: Understated dot-free eyebrows, flat `rounded-md` filter chips and schema type badges, pill primary CTAs (`rounded-full`), and two thin corner topographic contour clusters reserved for the home landing view (`/`).
- **Two first-class modes**:
  - **Light — Warm Parchment** (`#F6F2E9` canvas, `#F0EAE0` sidebar, `#FCFAF6` surface)
  - **Dark — Warm Espresso** (`#1C1916` canvas, `#171512` sidebar, `#24211D` surface)
- **Visual honesty**: No fake streaming tokens, no hidden hover-only trap warnings, and no decorative sparkles.

## Color Tokens & WCAG AA Contrast (`>= 5.2:1`)

Tokens are defined in `web/src/globals.css` (`:root` and `.dark`) and shared across Tailwind utilities, CodeMirror 6 (`--cm-*`), and thin warm scrollbars (`--scrollbar-*`).

| Role | CSS Token | Light (Warm Parchment) | Dark (Warm Espresso) | Contrast (Light / Dark) |
| :--- | :--- | :--- | :--- | :--- |
| Canvas | `--bg-canvas` | `#F6F2E9` | `#1A1714` | — |
| Sidebar | `--bg-sidebar` | `#F0EAE0` | `#141210` | — |
| Surface | `--bg-surface` | `#FCFAF6` | `#231F1B` | — |
| Surface Subtle | `--bg-surface-subtle` | `#F3EEE4` | `#1E1B17` | — |
| Recessed | `--bg-recessed` | `#EAE3D7` | `#312B25` | — |
| Warm Tint | `--bg-warm-tint` | `#F4E7DC` | `#2F2620` | — |
| Primary Ink | `--ink-primary` | `#1F1B18` | `#F7F2EA` | `15.8:1` / `15.5:1` |
| Muted Ink | `--ink-muted` | `#595148` | `#B8AEA2` | `7.1:1` / `7.9:1` |
| Hairline Border | `--border-hairline` | `#DDD4C7` | `#423B33` | — |
| Subtle Border | `--border-subtle` | `#EAE3DA` | `#332E27` | — |
| Brand Accent (Terracotta) | `--brand-accent` | `#9A4A2E` (fg `#FCFAF6`) | `#D68A67` (fg `#1A1714`) | `6.0:1` / `6.3:1` |
| Verified / Run (Moss) | `--status-verified` | `#566B54` (fg `#FFFFFF`) | `#7E9A7A` (fg `#141913`) | `5.8:1` / `5.8:1` |
| Warning | `--status-warning` | `#9A5216` (bg `#FBF3E6`) | `#E4B168` (bg `#2A2217`) | `5.6:1` / `8.1:1` |
| Danger | `--status-danger` | `#A5322A` (fg `#FFFFFF`) | `#E28078` (fg `#1F0E0D`) | `6.0:1` / `5.9:1` |
| Info | `--status-info` | `#375A7F` (bg `#EDF2F7`) | `#8BB0D6` (bg `#1B222B`) | `6.9:1` / `7.2:1` |

## Typography (Google Fonts via `web/index.html`, `vietnamese` + `latin`)

- **Display Serif**: `Newsreader` (`400`, `500`, `600`, normal & italic) — wordmark, hero heading, section titles, and dialog headings.
- **UI Sans**: `Inter` (`400`, `500`, `600`, `700`) — navigation, controls, prose, tables, and audit descriptions.
- **Monospace**: `JetBrains Mono` (`400`, `500`, `600`) — SQL, identifiers, provenance (`__source_row`), timestamps, and `tabular-nums` figures.

## Motion Guardrails (`motion/react`)

All motion primitives live in `web/src/lib/motion.ts` (`EDITORIAL_EASE = [0.22, 1, 0.36, 1]`, spring `{ stiffness: 360, damping: 32, mass: 0.9 }`) wrapped in `<MotionConfig reducedMotion="user">`.

- **Approved**: Shared `layoutId` pills/underlines (`Ask | Data | SQL`, `Data Traps | Rulebook | Schema`, `SQL Proof | Consensus & Rules`, `Fast | Deep`), subtle Home-only ambient contour drift and desktop pointer parallax (`useMotionValue` + `useSpring`), GPU `scaleX` vote bars, waiting step shimmer, and `AnimatePresence` accordions/upload rows.
- **Avoided**: Per-cell table animations, live-answer typewriters, and width transitions while dragging the split-pane resize handle.
