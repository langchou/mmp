# MMP UI Style Guide ("Obsidian Glass")

UI rules for MMP. Canonical `@theme inline` bindings live in `src/renderer/src/assets/main.css` and MMP's signature **Obsidian Glass** surface palette and semantic classes live in `src/renderer/src/assets/mmp-server-theme.css`; this file documents _roles and rules_, not raw hex values.

The visual identity is **MMP Obsidian Glass**: pure achromatic obsidian neutrals (`#09090b` canvas, `#121216` smoked bento cards, zero blue/slate cast) in Dark mode (the default in Server-First Web) paired with a crisp **Ceramic Instrument** Light counterpart (`#f5f5f7` canvas, `#ffffff` cards). Chrome recedes behind precision hairlines and frosted obsidian overlays, while color is strictly reserved for **Luminous Emerald vitality** (`--status-success` quota bars & online rings), semantic warnings/errors, and git decorations. Charts and activity heatmaps stay monochrome (`--chart-1`..`--chart-5` silver-to-graphite ramp). When in doubt:

- Reach for **secondary/accent/muted/border** before chromatic color.
- Reach for **CSS variables** before hardcoded hex.
- Match the nearest **shadcn primitive** before writing custom CSS.

## Deep dives

Read only when the task touches the topic:

- [`styleguide/color.md`](./styleguide/color.md): full role table, Obsidian Glass hierarchy, vitality & monochrome chart tokens, git decorations, list-row states. Read when picking a surface/foreground pair or styling rows.
- [`styleguide/components.md`](./styleguide/components.md): button, primitive-picker, tooltip, icon, shortcut-chip, form, and scrollbar specs. Read when touching one.
- [`styleguide/native-chat.md`](./styleguide/native-chat.md): chat type scale and colours. Read before any change under `components/native-chat/`.
- [`styleguide/ux-rules.md`](./styleguide/ux-rules.md): rationale for the UX rules below. Read when a rule's application is unclear.
- [`styleguide/ux-review-rubric.md`](./styleguide/ux-review-rubric.md): screen review rubric. Read when reviewing or polishing a screen, screenshot, or prototype.

## Tokens & Semantic Surface Classes

- `@theme inline` bindings, typography, scrollbars, and titlebar chrome live in `main.css`; MMP Obsidian Glass light/dark token values and reusable surface classes live in `mmp-server-theme.css`; primitives live in `src/renderer/src/components/ui/`.
- Never hardcode a hex value or Tailwind palette class (`bg-zinc-*`, `bg-emerald-*`) in component code (`shadcn/no-raw-colors`). A new token goes in `main.css` / `mmp-server-theme.css` in both light and dark modes, is exposed in `@theme inline`, then used.
- Need a tint? `color-mix(in srgb, var(--token) N%, var(--background))` against an existing token, never a new hex, so light/dark parity stays automatic.
- **Reusable Obsidian Glass surface classes** (`mmp-server-theme.css`, applied to native HTML containers rather than restyling shadcn primitives):
  - `.mmp-glass-shell`: subtle obsidian atmospheric top radial sheen + diagonal bottom-right specular glass reflection for showcase gates, landing, and dashboard canvases.
  - `.mmp-bento-card`: `rounded-2xl` elevated smoked bento surface (`bg-card`, `border-border`) with a top-lit `1px` specular highlight rim and soft ambient depth shadow.
  - `.mmp-vitality-bar`: luminous emerald progress fill (`--status-success`) with a soft emerald glow in dark mode, used for quota and healthy capacity bars.
  - `.mmp-status-capsule`: floating `rounded-full` frosted pill (`--floating-surface` + backdrop blur + `1px` specular border + elevation shadow) for compact live status summaries.
  - `.mmp-silver-emblem`: brushed diagonal metallic silver gradient badge (`linear-gradient(135deg, ...)`) for tier emblems and brand marks.

## Color

Tokens pair a **surface** with a **foreground** that meets contrast on it; always use them together. Role summary (full table in [color.md](./styleguide/color.md)):

- `background` = true obsidian / ceramic app canvas; `card` = smoked bento panels lifted off it; `popover` / `floating-surface` / `dialog-surface` = frosted obsidian menus and modals; `input` = form field border/fill token.
- `primary` = high-contrast monochrome affirmative action (`#f5f5f7` on `#09090b` in dark mode, `#09090b` on `#f5f5f7` in light mode), never decoration or hover. `secondary` = resting capsule pill surface and lower-emphasis controls.
- `muted` = recessed tracks, captions, placeholders, disabled chrome (`muted-foreground` for secondary labels and units); not body copy.
- `accent` = hover/selected capsule pill surface and active list rows; not solid affirmative buttons.
- `status-success` (`+ -background`, `-border`) = luminous emerald vitality accent for healthy quota meters, online node rings, and positive status chips.
- `chart-1`..`chart-5` = monochrome silver-to-graphite ramp (dark) / graphite-to-silver ramp (light) for cost bar charts, score bars, and token activity heatmaps.
- `destructive` = delete/discard/irreversible actions and error states; never Cancel.
- `border` = subtle neutral hairlines (`8%` white in dark, `7%` black in light); `ring` = neutral silver/graphite focus-visible outlines, not persistent decoration.
- `sidebar*` / `worktree-sidebar*` only inside sidebars; `editor-surface` for Monaco/markdown editor panes, not app chrome.
- `--git-decoration-*` only for git status, never other state.
- **List rows:** idle transparent; hover `bg-accent` (`bg-sidebar-accent` in the sidebar); cmdk keyboard selection uses `.jump-palette-item[data-selected='true']` in `main.css`; persistent current row is `bg-accent` plus `data-current="true"`. Never invent a "selected" color.

## Typography

- Sans is `Geist`, never `Inter` or system sans. Mono is `var(--font-mono)` for paths, code, terminal-adjacent UI, and anything literal.
- Hero KPI numerals in dashboards (quota percentages, token totals, cost figures, cluster capacity) use tight-tracked tabular numerals (`font-semibold tracking-tight tabular-nums text-foreground`) paired with quiet `text-xs text-muted-foreground` labels rather than noisy nested boxes.
- Body letter-spacing is set globally on `body`; don't override per component.
- Use Tailwind's scale. Common: 14px body/default buttons, 13px sidebar items and dense rows, 12px sub-text and paths, 11px uppercase meta/captions.
- Use `text-2xs` (11px) and `text-3xs` (10px), not `text-[11px]` / `text-[10px]`.
- Category labels: 11px, `font-semibold`, `uppercase`, `tracking-wider` (0.05em). Settings content uses sentence case without tracking: 14px row labels, `text-settings-detail` (12.5px) help, and `text-settings-heading` (15px) semibold section headings. Settings form rows use about 9px vertical padding (44px minimum), selects are 28px, and the centered content column is at most 720px with at least 32px side gutters. These density rules are scoped to `.settings-view-shell`; shared primitives retain their defaults elsewhere. Every Settings card that holds rows is a `SettingsGroup` (`settings/section-layout/SettingsGroup.tsx`): one 20px side inset, rules between rows, title outside the card; use its `collapse` prop, `SettingsGroupSubsection`, `SettingsGroupNestedRows` and `SettingsGroupDisclosure` instead of local padding or indents.
- Native chat has its own lint-enforced scale and colours: see [native-chat.md](./styleguide/native-chat.md).

## Radius and Capsule-Bento Geometry

- Radii derive from `--radius: 0.75rem` in `mmp-server-theme.css`.
- **Capsule & Bento hierarchy:**
  - **Bento containers & `Card`:** `rounded-2xl` (`.mmp-bento-card`) with `1px` hairline border and top specular rim (`rounded-xl` for compact `Card size="sm"`).
  - **Switchers, filters & badges (`TabsList`, `TabsTrigger`, `ToggleGroup` segmented variants, `Badge`, `Progress`, `.mmp-status-capsule`):** `rounded-full` capsule geometry.
  - **Standard buttons & inputs:** `rounded-md` / `rounded-lg` per primitive variant (`Button size="pill"` and `icon-round` use `rounded-full`). Match the existing primitive's radius; never override shape or colors on a shadcn primitive via `className` (`shadcn/no-restyle`).
- Three elevation levels, no fourth: (1) `border` hairline, the default for inline chrome; (2) `shadow-xs` / `.mmp-bento-card` top-rim + subtle depth shadow for outline controls and bento cards; (3) `shadow-floating` (and `.mmp-status-capsule`), reserved for frosted popovers, dialogs, and floating capsules; toasts and corner notification cards use `--notice-surface`, `--notice-border`, `shadow-notice`.

## Components

- Use the primitives in `src/renderer/src/components/ui/` before anything custom. Never reimplement headless behavior; extend the existing wrapper. Keep `data-slot` on roots, merge with `cn()` passing caller `className` last, and use CVA for multiple variants ([conventions](./styleguide/components.md#primitive-conventions)). Pass only layout classes (`flex`, `items-center`, `gap-*`, `w-full`, `mt-*`) to shadcn components (`shadcn/no-restyle`).
- **Buttons:** `default` = the single affirmative action; `secondary` = resting smoked capsule/button next to it; `outline` for toolbar/standalone; `ghost` for icon buttons and row triggers; `link` inline in prose; `destructive` never for Cancel. Use `ghost-inset` for controls inside clipped scroll regions. Match the size to the row height (`pill` and `icon-round` for capsule chrome).
- **Tabs & Segmented Switchers:** `TabsList` (`rounded-full bg-secondary/80 p-1`) + `TabsTrigger` (`rounded-full`) and `ToggleGroup variant="segmented-pill" | "segmented-card"` render capsule pill switchers (`variant="line"` / `size="header"` remain available for flush underline headers).
- **Progress:** `Progress` renders a sleek `h-2 rounded-full bg-secondary` track; pass `variant="vitality"` (or `.mmp-vitality-bar`) for luminous emerald quota/health meters.
- **Picking a primitive:** `Tooltip` (icon labels), `HoverCard` (rich preview), `DropdownMenu` (click menu), `ContextMenu` (right-click), `Popover` (click-revealed form/picker), `Dialog` (blocking decision only), `Sheet` (edge panel), `Select` (known list), `Command` in `Popover` (search), `repo-multi-combobox` pattern (searchable multi-select), `sonner` (transient confirmation), inline text + `Badge` (persistent status). Don't style one primitive to act like another ([table](./styleguide/components.md#picking-the-right-primitive)).
- Every dialog asking the user to trust, approve, run, or remove code (including plugin provenance/approval) uses `DialogContent surface="security"` so plugin themes can't restyle it; add `scrollable` when the whole dialog scrolls. Trust decisions outside a dialog (agent approval card, certificate override) go in `SecuritySurface`.
- Above a modal, older toasts sit behind its backdrop, dimmed and inert. Pressing one, or a new toast arriving, brings toasts forward; then close and actions work and the modal stays open with focus and unsaved input intact. Running a navigating action from there is an escape hatch and is tracked (`toast_action_over_modal`).
- **Tooltips** only name controls: never for visibly labeled controls, interactive content, or critical messages (those go inline). Use the app-root `TooltipProvider`, `<TooltipTrigger asChild>`, and `side="top" sideOffset={4}` by default ([spec](./styleguide/components.md#tooltips)).
- **Icons:** `lucide-react` only, default `size-4`, default stroke, color inherited from text. Loading is `<Loader2 className="size-4 animate-spin" />` ([spec](./styleguide/components.md#icons)).
- **Shortcut chips:** always `<ShortcutKeyCombo />` (or `<DropdownMenuShortcut>` in menus), never a one-off `<kbd>` or keys baked into label strings. The label MUST match the platform's actual binding. Never on Cancel, Dismiss, or `link` actions ([spec](./styleguide/components.md#keyboard-shortcut-chips)).
- **Forms:** follow `settings/SettingsFormControls.tsx`; errors via `aria-invalid`, never a hand-painted ring ([spec](./styleguide/components.md#form-anatomy)).
- **Scrollbars:** use `.scrollbar-sleek`, `.scrollbar-editor`, or `.worktree-sidebar-scrollbar` (sidebar only); don't write a fourth ([spec](./styleguide/components.md#scrollbars)).

## UX rules

These apply to every UI change. Rationale: [ux-rules.md](./styleguide/ux-rules.md). Reviewing a screen: [ux-review-rubric.md](./styleguide/ux-review-rubric.md).

- **UI copy must not overclaim.** Never imply the app took an action, made a decision, or observed a fact without real state or result data. Use neutral process language while pending; reserve result verbs ("skipped", "protected", "found", "verified", "deleted") for actual results. Copy is typo-free, concise, specific, and free of filler ("please", "simply", "just").
- **Match in-flight feedback to duration:** 0–100 ms none; 100 ms–1 s disabled only; 1–3 s disabled + spinner or label swap; 3 s+ or multi-step stage labels/progress. Pre-reserve space for label/icon swaps (`width`, not `min-width`). Bind disabled immediately; defer visible loading ~200 ms so local stays clean and SSH gets feedback.
- **Match siblings:** adjacent components in the same flow share icons, shortcut conventions, and submit semantics. Diverge only for a real role difference, or fix both. With no sibling, match the surrounding chrome.
- **Fold arrows lead section headings:** a heading that folds puts its chevron before the title (down while open, right while folded), so every arrow sits in one column whatever the title's length; titles of headings that don't fold line up with the folding ones. Only a full-width accordion row with trailing controls puts its chevron at the far end.
- **Keep the back-out path quiet:** Cancel, Dismiss, Close, and Discard are not destructive: ghost, no color, no shortcut chip, no animated affordance. Esc still works.
- Primary action obvious; common workflows in 1–2 actions; default focus on the likely field or primary action; Enter submits it, Esc backs out.
- Respect reduced motion per element: `motion-reduce:` for movement, still-but-working states for spinners (`LoadingSpinner`), and `motionSafeScrollBehavior()` for scripted scrolls.
- Missing data shows a direct action to acquire it. Toasts for transient results; inline persistent errors when the user must read, retry, copy, or act.

## Cross-platform

Every UI change must hold up on macOS, Linux, and Windows, in light and dark mode (with Server-First Web defaulting to Obsidian Dark when no theme preference is saved yet).

- Never hardcode `e.metaKey`: choose `metaKey` on Mac and `ctrlKey` elsewhere via `navigator.userAgent.includes('Mac')`. Menu accelerators use `CmdOrCtrl`.
- Labels show `⌘` / `⇧` on Mac and `Ctrl+` / `Shift+` elsewhere, matching the actual binding.
- On Mac, keep hit targets out of the traffic-light gutter (`titlebar-traffic-light-pad`).
- Loading, focus, and animation must hold up under 50–200 ms of SSH latency; verify under simulated latency or real SSH, not local only.

## When this guide is silent

If you have a UI question this doc doesn't answer:

1. Look at adjacent code in `src/renderer/src/components/` for the closest sibling, and follow its lead.
2. Check `src/renderer/src/components/ui/` for a primitive that already encodes the pattern.
3. If it's a token question, `main.css` and `mmp-server-theme.css` are canonical — use what's there, or add a new one in both light and dark.
4. If none of those resolve it, ask the user before inventing.
