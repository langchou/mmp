# Color roles in detail ("MMP Obsidian Glass")

Deep reference for [`docs/STYLEGUIDE.md`](../STYLEGUIDE.md#color). Base bindings live in `src/renderer/src/assets/main.css` and MMP's Obsidian Glass light/dark palette lives in `src/renderer/src/assets/mmp-server-theme.css` (`:root:not(.dark)`, `:root.dark`); this file documents roles and pairing rules.

## Palette Architecture

MMP pairs two zero-blue-cast neutral modes:

- **Obsidian Dark (`.dark`, default in Server-First Web):** True obsidian canvas (`--background: #09090b`), recessed obsidian sidebar (`#0b0b0e`) and editor (`#0c0c0f`), elevated smoked bento cards (`--card: #121216`) with `rgb(255 255 255 / 0.08)` hairlines and a `1px` top specular highlight, frosted obsidian overlays (`rgba(18, 18, 22, 0.92)` + backdrop blur), resting capsule pills (`--secondary: #1a1a20`), and active/hover capsule pills (`--accent: #24242c`).
- **Ceramic Instrument Light (`:root:not(.dark)`):** Soft ceramic paper canvas (`--background: #f5f5f7`), crisp white bento cards (`--card: #ffffff`) with `rgb(0 0 0 / 0.07)` hairlines and ambient shadow, `#ececef` capsule tracks, and `#09090b` ink.

## Role table

Tokens come in pairs: a **surface** and a **foreground** that meets contrast on it. Always use them together.

| Role                                                 | Use it for                                                                              | Don't use it for                                    |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `background` / `foreground`                          | App canvas, primary hero numerals, default body text                                    | Bento cards, popovers, sidebar (have their own)     |
| `card` / `card-foreground`                           | Smoked bento panels lifted off the canvas (`.mmp-bento-card`)                           | The canvas itself                                   |
| `popover` / `popover-foreground`                     | Frosted floating menus, dropdowns, hovercards (`floating-surface` / `dialog-surface`)   | Inline UI                                           |
| `primary` / `primary-foreground`                     | The single monochrome affirmative action in a flow (Save, Confirm, Sign in)             | Decorative accents; hover states; secondary actions |
| `secondary` / `secondary-foreground`                 | Resting capsule pill tracks (`TabsList`), recessed progress tracks, secondary buttons   | The affirmative action                              |
| `muted` / `muted-foreground`                         | Recessed subtle fills, metric labels, units, captions, placeholders                     | Body copy; primary actions                          |
| `accent` / `accent-foreground`                       | Selected/hovered capsule pills (`TabsTrigger`), ghost hover, active list rows           | Solid affirmative buttons                           |
| `status-success` (+ `-background`/`-border`)         | Luminous emerald vitality bars (`.mmp-vitality-bar`), online rings, healthy quota chips | Generic decoration or primary buttons               |
| `status-warning` (+ `-background`/`-border`/`-text`) | Approaching-limit capacity bars and caution callouts                                    | Errors or destructive actions                       |
| `destructive` / `destructive-foreground`             | Delete, discard, irreversible-action buttons; critical capacity & error states          | Cancel buttons (Cancel is not destructive)          |
| `chart-1` .. `chart-5`                               | Monochrome silver-to-graphite (dark) / graphite-to-silver (light) charts & heatmaps     | Status indicators or text copy                      |
| `border`                                             | All hairlines: dividers, bento card edges, capsule borders                              | Heavy emphasis; that's `ring`                       |
| `input`                                              | Form field border/fill emphasis                                                         | Anywhere outside form fields                        |
| `ring`                                               | Neutral silver/graphite focus-visible outlines and selection halos                      | Persistent decoration                               |
| `sidebar` / `worktree-sidebar` (+ variants)          | Left navigation and worktree sidebars                                                   | Main canvas cards or modals                         |
| `editor-surface`                                     | Background of Monaco / markdown editor panes                                            | App chrome                                          |

The `sidebar` and `worktree-sidebar` families keep sidebar hover, selected, and divider contrast tuned independently from main bento cards.

`editor-surface` is its own token (`#0c0c0f` in dark mode, `#fafafa` in light mode) so Monaco and markdown editors sit cleanly beside `#09090b` chrome and `#121216` bento cards.

## Vitality Accent & Monochrome Data Visualization

- **Luminous Emerald Vitality (`--status-success`):** `#1fd855` in dark mode (`#16a34a` in light mode) with `--status-success-background` and `--status-success-border`. Pair with `.mmp-vitality-bar` on quota/capacity progress fills for a subtle emerald glow, or hollow/filled emerald status rings inside `.mmp-status-capsule`.
- **Monochrome Chart Ramp (`--chart-1`..`--chart-5`):** Cost bar charts, scheduler score bars, and token activity matrices stay strictly achromatic (`#f4f4f6` -> `#c4c4cc` -> `#8e8e98` -> `#52525b` -> `#32323a` in dark mode; inverted graphite-to-silver in light mode) so luminous emerald remains the unmistakable focal signal on the screen.

## Git decoration colors

For diff status, file-tree decorations, and the changes view, use the `--git-decoration-*` tokens: `added`, `modified`, `deleted`, `renamed`, `untracked`, `copied`, `ignored`. Use these _only_ for git status.

Diff hunks (line, changed-character and gutter tints in chat diffs and Monaco's diff editor) use `--diff-added` / `--diff-removed` and their `-background`, `-emphasis` and `-gutter` tints instead. Diff _text_ in chat uses `text-chat-diff-added` / `text-chat-diff-removed`.

## List rows & Capsule Pills: idle, hover, active

- **List rows:**
  - **Idle:** transparent background.
  - **Hover:** `bg-accent` (in the worktree sidebar, `bg-sidebar-accent`).
  - **Keyboard-selected (cmdk highlight):** use `.jump-palette-item[data-selected='true']` in `main.css` (`color-mix` foreground into background plus an inset ring).
  - **Persistent "current" / "active" row:** `bg-accent` plus `data-current="true"`.
- **Capsule filter & tab pills:**
  - **Idle:** `rounded-full bg-secondary/60 text-muted-foreground hover:bg-secondary hover:text-foreground` (or inside a `rounded-full bg-secondary/80 p-1` track).
  - **Active:** `rounded-full bg-accent text-foreground border border-border` in dark mode (`bg-card shadow-xs` in light mode).
- **Don't:** hardcode raw hex or Tailwind color scales (`bg-zinc-*`, `bg-emerald-*`, `bg-[#...]`) in `.tsx`. Mix from existing tokens so light/dark parity stays automatic.

## Color mixing

When you need a tint (e.g. a 12% primary wash on hover), use `color-mix` against the existing token, not a new hex:

```css
background: color-mix(in srgb, var(--primary) 12%, var(--background));
```
