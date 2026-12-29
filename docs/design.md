# Design rules

These rules are taken from Lock, Parcel and Escale, the reference apps: the kit's code follows
them, and every app keeps them. Numbers are the real ones in the code. When a rule and the code
disagree, the kit is fixed (or this page, when the kit is right).

Paths below are the kit's (`@beedywool/kit`): `lib/x.ts` is `web/lib/x.ts`, a component is in
`web/components/`. The **Components** page of the kit's demo (`demo/`, `/components`) and of the
template show every piece below, working. The screenshots in [reference/](reference/) come from the
template's.

| Reference                         | Screenshot                                                                                                                                                                                                   |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Shell, dark, desktop              | [reference/shell-dark.png](reference/shell-dark.png)                                                                                                                                                         |
| Shell, light, another seed        | [reference/shell-light.png](reference/shell-light.png)                                                                                                                                                       |
| Phone: bottom bar, page           | [reference/phone-home.png](reference/phone-home.png)                                                                                                                                                         |
| Every component                   | [reference/components-dark.png](reference/components-dark.png), [reference/components-light.png](reference/components-light.png)                                                                             |
| One area at a time                | `reference/ref-*.png` (buttons, fields, folding, windows…)                                                                                                                                                   |
| Dialogs, menu, snackbar           | [reference/dialog.png](reference/dialog.png), [reference/fullscreen-dialog.png](reference/fullscreen-dialog.png), [reference/menu.png](reference/menu.png), [reference/snackbar.png](reference/snackbar.png) |
| Inside the Launcher, theme shared | [reference/launcher-shared.png](reference/launcher-shared.png)                                                                                                                                               |

---

## 1. Principles

- **Material 3 Expressive, Material You.** Every color comes from one seed; shapes are rounded
  and playful (M3 shapes for marks and loaders); motion follows springs and the M3 easing curves.
- **Mobile first, three layouts.** Phone (bottom bar), desktop (navigation rail), half-open
  foldable (two panes either side of the hinge). Everything works at 360 px wide.
- **Nothing jumps.** Content folds open and shut in height, pages fade through, lists slide,
  cards keep their height while loading (skeletons), the scrollbar gutter is always reserved.
- **Offline is normal.** The interface opens without a network; data worth reading offline is
  kept and marked as a saved copy.
- **Quiet by default.** Notifications say only the app's name and a neutral line unless "Show
  details" is on. No sound, no badges that shout, no red unless something is wrong.
- **Self-contained.** Fonts and icons are self-hosted, no CDN, no tracking, no third-party script.

## 2. Color and theme

`lib/theme.ts` generates the palette from the **seed** with Material's **tonal spot**
scheme (`@material/material-color-utilities`, the scheme Android uses for wallpaper colors) and
writes it as CSS variables on `:root`. `styles.css` holds the baseline purple values so the first
paint is already right.

| Variable                         | M3 role                   | Use                                                                                  |
| -------------------------------- | ------------------------- | ------------------------------------------------------------------------------------ |
| `--surface`                      | surface                   | Page background; the status bar (`theme-color`) and app bars                         |
| `--scc`                          | surface container lowest  | Behind cards while they move (launcher stage)                                        |
| `--scl`                          | surface container low     | Raised quiet surfaces                                                                |
| `--sc`                           | surface container         | **Cards**, bottom bar, menus                                                         |
| `--sch`                          | surface container high    | **Fields**, rows inside cards, dialogs, switch rows, skeleton                        |
| `--schh`                         | surface container highest | Fields **inside** a dialog or a section (one step above their surface), step buttons |
| `--primary` / `--on-primary`     | primary                   | Filled buttons, the chosen segment, links, focus ring, active tab                    |
| `--pc` / `--on-pc`               | primary container         | The app mark's cookie, the FAB-like hub, selection                                   |
| `--secc` / `--on-secc`           | secondary container       | Tonal buttons, active nav pill, chips, close button                                  |
| `--tertiary`, `--tc` / `--on-tc` | tertiary                  | Accents, notes that need the eye ("Controlled by an external source")                |
| `--error`, `--ec` / `--on-ec`    | error                     | Destructive actions, error snackbar, "Saved copy" offline note, offline icon         |
| `--on-surface`                   | on surface                | Text                                                                                 |
| `--on-sv`                        | on surface variant        | Secondary text (`.muted`), icons in rows                                             |
| `--outline`, `--outline-v`       | outline, outline variant  | Outlined buttons and chips, dividers, scrollbar                                      |

- **Fixed status colors** (`--ok`, `--warn`, `--bad` and their `--on-*`) don't follow the seed,
  so a state always reads the same. They have light and dark values.
- **Tones** (`.tone-neutral`, `.tone-primary`, `.tone-tertiary`, `.tone-ok`, `.tone-warn`,
  `.tone-bad`) set `--tone`, `--on-tone`, `--tone-strong` on an element; `.chip.tone` and status
  shapes read them.
- **Seeds**: Violet `#6750A4` (default), Teal `#006A6A`, Blue `#0061A4`, Rose `#984061`, Green
  `#386A20`, Orange `#8B5000`, Red `#B3261E`, Indigo `#4355B9`, Olive `#5B6300`, Slate `#5B5F72`.
- **Mode**: Light, Dark, System (default). Settings → Appearance shows both, saved in the browser
  (`<app id>.seed`, `<app id>.mode`).
- **`<meta name="theme-color">`** is set to `--surface` on every change: the status bar and the
  app's top area read as one band. In a native shell (a Capacitor APK, edge to edge) the page runs
  under a transparent status bar: AppShell keeps a fixed `--surface` band as tall as
  `env(safe-area-inset-top)` over it (0 in a browser), so scrolled content never shows under the clock.
- **Launcher theme sharing**: inside the Launcher's frame, the Launcher's seed and mode win, live
  (`external` in `theme.ts`, protocol in [theme-sharing.md](theme-sharing.md)). Appearance then
  shows the tertiary note "Controlled by an external source…" and its controls are inert at 38 %
  opacity. The app's own choice is kept and comes back when sharing stops.
- Never hard-code a color in a component: use a role. The only fixed colors are the seeds, the
  status colors and the app icon (`#4f378b` shape, `#eaddff` glyph).

## 3. Typography

Google Sans Flex (self-hosted, weights 300–700, `font-display: swap`), fallbacks `'Google Sans',
'Roboto Flex', system-ui`. Code: `--mono`.

| Text                            | Size                            | Weight               | Other                                                                       |
| ------------------------------- | ------------------------------- | -------------------- | --------------------------------------------------------------------------- |
| Body                            | 15 px                           | 400                  | line-height 1.45                                                            |
| Brand (wordmark at the top)     | 30 px, 22 px on a phone         | 500                  | capitals, letter-spacing 0.14em                                             |
| Page title `h1`                 | 30 px                           | 500                  | the short description follows it on the same line (`.page-title`, baseline) |
| Card title `h2` (`.card-head`)  | 20 px                           | 500                  | preceded by a 22 px icon                                                    |
| Dialog title                    | 22 px                           | 500                  |                                                                             |
| Empty state `h2`                | 20 px                           | 500                  |                                                                             |
| Small / secondary               | 13 px (`.small`)                | 400                  | `.muted` for color                                                          |
| Buttons, tabs                   | 14 px                           | 600                  | `.btn-lg` 15 px                                                             |
| Chips                           | 12 px                           | 600 (outlined 500)   |                                                                             |
| Form group label (`.sec-label`) | 13 px                           | 600                  | on-surface-variant, icon 18 px                                              |
| Field label (`.tf .lbl`)        | 12 px                           | 500                  | primary color                                                               |
| Nav labels                      | 12 px (11 px in the bottom bar) | 500, 600 when active |                                                                             |

Numbers that line up use `font-variant-numeric: tabular-nums` (counters, prices, clocks).
Headings have no margin (`h1, h2, h3 { margin: 0 }`): spacing comes from gaps.

## 4. Shape

| Element                                                    | Radius                                                                                         |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Card (`.card`), dialog                                     | 28 px                                                                                          |
| Button (40 px high)                                        | 20 px (pill); `.btn-lg` 48 px high, 24 px                                                      |
| Icon button                                                | 40 × 40, 20 px (circle); close button 44 × 44 circle                                           |
| Rounded search field (`.field`, 48 px)                     | 24 px                                                                                          |
| Filled text field (`.tf`, 56 px)                           | 12 12 4 4 px, 2 px bottom line                                                                 |
| Chip                                                       | 8 px                                                                                           |
| Connected button group (`.segmented`)                      | 8 px inside, 20 px on the outer ends; the chosen one becomes a 20 px pill                      |
| Connected action buttons (`.btn-group`)                    | same shape for actions (no chosen state); a pressed button rounds to 20 px                     |
| Counter tile (`.step-tile`), notes, tiles in lists         | 12 px                                                                                          |
| Form sections (`SectionList`)                              | 6 px, 20 px on the first and last corners, 2 px apart                                          |
| Linked rows (`.linked` around `SwitchRow`s or option rows) | same: 6 px, 20 px on the outer ends, 2 px apart; never separate rounded rows stacked with gaps |
| Snackbar                                                   | 12 px                                                                                          |
| Tooltip                                                    | 6 px                                                                                           |
| Nav pill (active section)                                  | 56 × 32, 16 px                                                                                 |
| Switch                                                     | 52 × 32 track                                                                                  |
| Slider (`M3Slider`)                                        | 16 px track, 8 px round ends, 2 px beside the handle (6 px apart); handle 4 × 44 px, 2 px      |

**M3 shapes** (`M3Shape`, `lib/shapes.ts`): `cookie` (9 lobes), `clover` (4), `sunny` (8),
`flower` (6), `burst` (12). The **app mark** (`AppMark`) is the cookie in `--pc` with the app's
glyph filled in `--on-pc`, 48 px in the rail, 72 px in empty states and on the sign-in card. The
**app icon** is the 12-wave "sunny" shape `#4f378b` with the glyph `#eaddff` (maskable and Apple
icons on `#eaddff`), made by `tools/build-app-icons.mjs`.

## 5. Spacing and gaps

Spacing comes from `gap` on flex and grid containers, never from margins between siblings
(margins are for pulling something to an edge).

| Where                                      | Value                                                                             |
| ------------------------------------------ | --------------------------------------------------------------------------------- |
| Main column padding                        | 24 32 48 px on desktop; 16 16 96 px on a phone (96: above the bottom bar)         |
| Content max width                          | 1340 px                                                                           |
| Between the blocks of a page (`.page`)     | 16 px                                                                             |
| Between cards in a column, between columns | 16 px                                                                             |
| Card padding                               | 20 px 22 px                                                                       |
| Card head (icon, `h2`, actions)            | gap 12 px, 12 px below it                                                         |
| Rows in a card (`.row`)                    | gap 14 px, padding 12 px 6 px, 1 px `--sch` line between rows (none on the first) |
| Settings rows (`.setting`)                 | gap 16 px, padding 14 px 0, 1 px line between                                     |
| Lists of cards (`.card-grid`)              | gap 12 px, `repeat(auto-fill, minmax(min(360px, 100%), 1fr))`                     |
| Tiles (`.tiles`)                           | gap 10 px, `minmax(min(220px, 100%), 1fr)`                                        |
| Buttons side by side                       | gap 8 px                                                                          |
| Connected button group                     | gap 2 px                                                                          |
| Inside a button (icon, label)              | gap 8 px (`.segmented` 6 px)                                                      |
| Chip (icon, label)                         | gap 6 px, padding 4 px 10 px                                                      |
| Switch rows stacked                        | gap 8 px                                                                          |
| Form fields stacked                        | gap 16 px (dialogs)                                                               |
| Empty state                                | gap 12 px, padding 32 px 16 px, text max 420 px                                   |

**Columns**: Settings-like pages use two columns of cards (`.cols` / `.col`, flex, gap 16 px,
cards keep their own height); under **900 px** they become one. A full-width card under
columns of unequal height leaves a hole: put it in a column.

**Breakpoints**: 760 px (phone layout: bottom bar, large floating dialogs), 900 px (one column),
600 px (tabs stack their icon over the label), 380 px (tab labels 11 px).

## 6. Layout and navigation

`components/AppShell.vue`:

- **Wide screens**: a **navigation rail** 96 px wide, sticky, full height, 1 px `--sch` line on its
  right. The app mark (48 px) at the top links home. Each section: a 56 × 32 pill holding the icon
  (22 px), the label under it (12 px). The current section: pill in `--secc`, **icon filled**,
  label `--on-surface` weight 600.
- **Phone (≤ 760 px)**: a **bottom bar** 64 px + the safe area, `--sc`, fixed. **At most four
  sections** in it (`mobile: true`), shared between both sides.
- **The hub**: only when there are more sections than fit (`mobile: false` ones), a large M3
  **cookie** (64 px, `--pc`, raised 26 px above the bar, drop shadow) sits in the middle. Tapped,
  it turns 90° and its `+` turns 45°, a scrim (`rgb(0 0 0 / .45)`) covers the page, and the other
  sections open in the **hub menu** (M3 Expressive FAB menu, as a grid): a `--sc` panel, 28 px
  corners, 12 px padding, as wide as its tiles (88 px each, shrinking to fit 24 px inside the
  screen), centred 16 px above the shape. Each section is a tile: a 56 px rounded square (18 px
  corners, `--sch`; `--secc` with the filled icon when current, 28 px corners while pressed) with
  its 26 px icon, and its label (12 px, 600) under it, never on another tile. Four across (three
  for six or nine, so no row is left with one); 8 sections fit two rows at 360 px, and a very short
  screen scrolls inside the panel, never off the screen. The panel grows from the shape on the
  spring (`cubic-bezier(0.34, 1.4, 0.64, 1)`, 420 ms, from 60 % and 40 px lower), the tiles rise
  10 px and fade in 25 ms apart (320 ms `--ease-decel`); closing is a 180–200 ms fade. Escape, Back
  (Android's button or gesture: the menu pushes a history entry) or a tap on the scrim close it and
  focus goes back to the shape; arrows move between the tiles. A section chosen replaces the menu's
  history entry, so Back from it returns to the page under. The hub carries the badges of the
  sections it holds. With four sections or fewer there is **no hub**.
- **Top bar**: the **brand** (the app's name in capitals, 30 px / 22 px, letter-spacing 0.14em),
  then the **offline icon** when offline: a red (`--error`) filled `cloud_off`, 22 px, never a
  pill or a banner. On a phone an "Install app" tonal button appears when the browser offers it.
- **Badges** on a nav pill: M3 large badge, 16 px high, `--error`, top end of the icon, 99+ max.
- **Pages** start with `.page-title`: the `h1` and, on the same line, a short muted description
  or count ("3 left of 5"), on one baseline. Actions of the whole page go at the end of that line
  in `.acts` (filled for the main one), centred on it. A page under another starts with a
  `.back` icon button whose icon sits on the page's left edge; a trailing icon button's icon sits on
  the right edge. These rules live in `styles.css` only: pages don't restyle their title row.
- **Sign-in** (`LoginView`): one centered card (max 420 px), the mark (72 px), the brand, one
  large filled button "Sign in with BlackLight". Refusals come back as a red notice.
- **App lock** (`AppLockScreen`): replaces everything (nothing of the app is rendered behind it).
- A section is current on its own path and the paths under it (`/items/3` belongs to `/items`).

### Viewer and editor: edge to edge

The picture owns the whole screen; what you do floats over it on dark, nearly solid pieces (the dark
roles, whatever the theme).

- **Viewer** (`MediaViewer`): Back and ⋮ at the top, the `title` slot in a pill between them (the title
  and the place by default). At the bottom the neighbours (`ViewerStrip`: tap one, or slide along them; for posts of several pictures, `groupAt`, the post's own only; an arrow stands past
  its end when a step there goes to another post or page; off in Settings → Appearance, `lib/viewerStrip.ts`, posts get dots)
  over the actions: the `dock` slot, or the `actions` slot followed by a Details button; at most five, the
  main one filled and labelled. A video's controls are a line at the top of that same bar, which unfolds
  for a video. A tap hides or shows them all.
- **On a wide screen** (from 900 px) the actions stand in the top bar and the picture fits between the
  bars: nothing covers it.
- **Details**: a panel from the right, opened by its button, `i` or a swipe up. Over the dimmed picture on
  a phone (a swipe to the right, a tap beside it or Back closes it); beside the picture where there is
  room, which it leaves open for the next one.
- **Editor** (`MediaEditor`): on a phone the tools are one floating card, the tabs its last row, each with
  its icon and its name; in Adjust and Filters a tall picture runs under the card, the dial's number large
  over it. On a wide screen the tools are a card on the right.
- **A bar no wider than its actions**: with a few of them (up to three) the bottom bar's surface keeps to
  them; a video's controls open it to its whole width.
- **From the tile and back**: the picture scales evenly (never squashed) under a rounded window that opens
  from the tile's corners, on the `flight` spring; the stage fades in step with it. Pulled down, the picture
  follows the finger, a little smaller, over the page, and drops into its tile when let go.
- **Opening and closing**: the page's controls and the viewer's never show at once: the viewer's come once
  the page is dark, and are gone before it shows again.

### Toolbars on one centre line

Every control of a toolbar (the top bar, a card's head, a row of buttons, a dialog's actions) shares
the row's vertical centre, within 1 px; a larger main button is centred on the same axis. In a title
row the back button and the page's actions are centred on the title's first line (43.5 px), and a
taller control (a 56 px select) overflows that line evenly. `node tools/aligncheck.mjs <base>`
measures every one at 360 and 1280 px and lists what is off (and, as notes, rows that wrap).

## 7. Motion

Respect `prefers-reduced-motion`: a global rule in `styles.css` brings every animation and
transition to 0.01 ms, `lib/motion.ts` runs springs at duration 0, loaders stay on their first
shape. Nothing may rely on an animation finishing to work.

**Curves** (`styles.css`):

| Token            | Value                                        | Use                                                                                   |
| ---------------- | -------------------------------------------- | ------------------------------------------------------------------------------------- |
| `--ease`         | `cubic-bezier(0.2, 0, 0, 1)`                 | M3 standard: state changes, color, things that move within the screen                 |
| `--ease-decel`   | `cubic-bezier(0.05, 0.7, 0.1, 1)`            | M3 emphasized decelerate: things that **arrive** (pages, rows, sheets, folds opening) |
| spring overshoot | `cubic-bezier(0.34, 1.56, 0.64, 1)` (or 1.4) | Playful shape changes: hub and its menu, switch thumb, lifted tiles                   |
| accelerate       | `cubic-bezier(0.3, 0, 0.8, 0.15)`            | Things that **leave for good** (a pill shrinking away)                                |

**Springs** (`lib/motion.ts`, M3 Expressive scheme, turned into CSS `linear()` easings with the
real settle time; use `animate(el, keyframes, 'defaultSpatial')`):

| Spring           | Stiffness / damping | Settles in | Use                                                               |
| ---------------- | ------------------- | ---------- | ----------------------------------------------------------------- |
| `fastSpatial`    | 800 / 0.6           | ~360 ms    | Small moves with bounce: an item settling, an icon popping in     |
| `defaultSpatial` | 380 / 0.8           | ~430 ms    | Panels and pages moving, cards sliding                            |
| `slowSpatial`    | 200 / 0.8           | ~600 ms    | Large moves across the screen                                     |
| `fastEffects`    | 3800 / 1            | ~150 ms    | Quick fades                                                       |
| `defaultEffects` | 1600 / 1            | ~230 ms    | Fades, color                                                      |
| `slowEffects`    | 800 / 1             | ~300 ms    | Glides with no overshoot: rows of pills sliding into place (FLIP) |

Spatial springs may overshoot a little; effects springs never do. A layout change that moves
several things (pills, tiles) animates them **from where they were** (FLIP: measure, change,
animate the difference), never by transitioning width or padding (the row reflows every frame
and jitters).

**Durations in the code**:

| What                                      | Motion                                                                                                                                                           |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Page change (`App.vue`)                   | leave: fade + 6 px up, 120 ms `--ease`; enter: fade 200 ms + rise 10 px 260 ms `--ease-decel`; the scroll waits for the old page to be gone (`lib/pageLeave.ts`) |
| Something arriving (`.rise-in`)           | fade + 8 px rise, 320 ms `--ease-decel`, once (a re-sort doesn't replay it)                                                                                      |
| Folding open / shut (`lib/collapse.ts`)   | height + fade + 6 px, `240 ms + 0.4 ms per px`, at most 520 ms, `--ease`; the flex/grid gap before it folds too                                                  |
| `M3Expand`, `M3Reveal`, `CollapsibleCard` | `grid-template-rows` 0fr ↔ 1fr, 300–320 ms `--ease-decel`, fade; clipped only while moving                                                                       |
| Chevron of a disclosure                   | rotate 180°, 250 ms `--ease`                                                                                                                                     |
| State layer                               | opacity 200 ms `--ease`: hover 8 % (mouse only, `@media (hover: hover)`), press 12 %                                                                             |
| Button group choice                       | radius, background, color 200 ms `--ease`                                                                                                                        |
| Tab indicator                             | `scale` 0 → 1 on X, 250 ms `--ease-decel`                                                                                                                        |
| Dialog open                               | fade + scale 0.94 → 1, 300 ms `--ease-decel`; large dialogs on a phone rise 40 px, 320 ms                                                                        |
| Dialog close                              | fade + scale 0.96, 180–200 ms `--ease` (sheets slide 40 px down)                                                                                                 |
| List moves (`TransitionGroup .list-move`) | `transform` 380 ms `--ease` (Vue moves items with transform: transition `transform`, not `translate`)                                                            |
| Shape loader (`ShapeLoader`)              | every 700 ms the next shape and a 140° turn, 650 ms spring; paused off screen                                                                                    |
| Skeleton to content (`LoadSwap`)          | shown after 300 ms, at least 500 ms; skeleton out 200 ms `--ease`, content in 280 ms `--ease-decel`, height glides (`slowEffects`)                               |
| Tooltip                                   | fade + 4 px, 150 ms                                                                                                                                              |
| Switch thumb                              | 16 → 24 px and slides, 350 ms `cubic-bezier(0.34, 1.56, 0.64, 1)`                                                                                                |
| Numbers that change (`RollingText`)       | each changed digit rolls out and in (from above when counting down)                                                                                              |

## 8. Scroll

- `html { overflow-x: clip }`: nothing slides past the screen's edge into a sideways scroll.
- `scrollbar-gutter: stable`: the scrollbar's place is always reserved, nothing shifts when it
  appears. Scrollbars are thin and themed (`--outline-v`, 10 px, rounded thumb).
- **Modals lock the page** (`lib/scrollLock.ts`): counted, so nested dialogs unlock only when the
  last one closes. Dialog bodies use `overscroll-behavior: contain`.
- **Sideways rows** (button groups, tabs, `[data-hscroll]`): no scrollbar; the hidden side fades
  over 32 px (`data-fade="l"`, `"r"`, `"l r"`, kept up to date by `lib/hscroll.ts`).
- **Scrollbars**: thin and in the theme colors with a mouse only (`@media (hover: hover) and
  (pointer: fine)` in `styles.css`). Never style a scrollbar for touch screens: any
  `scrollbar-width`, `scrollbar-color` or `::-webkit-scrollbar` rule turns Chrome's overlay
  scrollbar on Android (shown while scrolling, then gone) into a permanent bar down the side of
  pages and dialogs. On touch screens a popup keeps a visible scrollbar (accessibility), its track
  inset 28 px from the top and bottom (the card's radius) so it never runs over the rounded corners.
- **Dialogs scroll inside**, 20 px from the top and bottom so the scrollbar never bites the
  rounded corners. A long area inside a dialog: `.dialog-scroll` (the scrollbar sits on the
  dialog's edge). On a phone, large dialogs stay **floating cards** (12 px from the sides, 16 px
  from the top and bottom, 28 px corners), never full screen or glued to the bottom edge: they
  scroll as **one block**, no second scroll inside, the header and the actions stick to the
  card's own top and bottom. Only `M3FullscreenDialog` takes the whole screen on a phone: the
  dialog for a big task with lots of content or actions. Both stay in every app: `M3Dialog` for
  small and light dialogs, `M3FullscreenDialog` for big ones.
- A select's menu scrolls **its own list** to the active option, never the page.
- A new page scrolls to the top (or the saved position) only after the old one faded out.
- Swapping content in place (tabs): keep the holder's height until the new content is in
  (`lib/holdHeight.ts`), so the page never gets shorter for a moment and the scroll doesn't snap.
- Dragging (reordering) prevents the page's scroll only while something is held.

## 9. Folding, collapsing, foldables

Content that appears or goes **never pops**. Pick:

| Component                        | For                                                                                                                                                                                                    |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `M3Expand`                       | A disclosure: a summary row that opens its content (replaces `<details>`)                                                                                                                              |
| `CollapsibleCard`                | A card whose content folds away; the whole header is the toggle, folded it shows a one-line summary; open/closed remembered per card id (`lib/cardState.ts`); `attention` opens it without remembering |
| `FormSection` in a `SectionList` | One section of a long form: icon, title, one-line summary of what's chosen; fields open below                                                                                                          |
| `M3Reveal :show`                 | Content that stays mounted, shown or hidden (slides and fades)                                                                                                                                         |
| `M3Grow`                         | One element shown with `v-if` that can't stay mounted (its data is null when off)                                                                                                                      |
| `Collapse`                       | Any `v-if` child folding in height, fade, and the gap before it (`lib/collapse.ts`)                                                                                                                    |
| `animateHeight(el, from, to)`    | A list growing or shrinking in place ("Show all")                                                                                                                                                      |
| `HeightGlide`                    | Content that changes in place (a first comment replacing "No comments yet", loading giving way to a list): the holder's height follows on a spring, what's below glides                                |
| `TransitionGroup` + `foldHooks`  | Rows of a list added or removed (people, invites, links, the access list): each folds in and out                                                                                                       |

**Half-open foldables** (book posture, `lib/fold.ts`): `useBookPosture()` gives the two screen
segments (Viewport Segments API, Chrome on Android); `splitStyle()` makes the page a grid with
the left pane up to the hinge and the gap over it (`.page.split`, `.pane-l`, `.pane-r`): the
search or the list on the left, the detail on the right, nothing on the hinge. Dialogs open in
the right half.

**Media side by side** (`lib/sideBySide.ts`, `MediaViewer`, `MediaEditor`): the viewer's details and
the editor's tools go beside the picture when the screen is wide enough and not tall and narrow:
from the layout's desktop width (viewer 1100 px, editor 900 px), and from 600 px when the screen is at
least 4/5 as wide as tall (an open foldable ≈ 0.83–1.2, a tablet or phone on its side; a tablet upright,
3/4, isn't): else the details come over the picture, the tools under it. A fold the browser reports (`readFold()`, either way) puts the split on the hinge:
the picture on one side, the details or tools on the other. Settings → Appearance shows
`SideBySideSetting` (Automatic / Always from 600 px / Never below 1100 px), kept per device.

**On a phone the picture stands midway between the viewer's bars**, not in the middle of the screen; and
it stays there when they hide. Its place is known before it loads (the tile's shape); a full picture of
another shape opens from what showed, over it. A swipe caught mid-slide goes on from where it shows. The picture flies
under the viewer's controls, which fade in over it, and closed before it lands it turns around where it is.

**Albums** (`CoverWall` of `CoverCard`, `CoverHero`): a wall of covers, the newest large, the name and what it
holds over each; the album's page starts with its cover (edge to edge at the top of a phone, a wide card on a
computer), the page rising over its bottom edge. The app hides its top bar on that page.

### Jump scan

`node tools/jumpscan.mjs <base> [--only a,b] [--shots dir] [--json out] [--verbose]` opens every
surface in Chromium at 360 (touch) and 1280 px (mouse) on a running server with `AUTH=none`. It plays
what people do there (open and close every dialog, menu and select, fold cards, flip switches) and
reports per scenario:

- **CLS**: the browser's layout-shift entries with no input just before (`PerformanceObserver`,
  `layout-shift`, buffered). Over 0.001 is a bug.
- **Jumps**: a sampler reads the blocks' boxes every frame; one that moves more than 3 px in a single
  frame between two still frames, with no animation on it or before it, was teleported.
- **Pops**: a block that appears at full opacity with nothing animating it (listed with
  `--verbose`).
- **Dialog heights**: every open dialog's layout height (its open animation only scales it), frame
  by frame, from its first frame to 1.6 s after it opened. A change with no input since it opened is
  a bug (growing in from 0, late content, a skeleton of the wrong size). `--only dialogs` opens each dialog once; a new app
  adds its dialogs to that scenario.

`--only selftest` proves the detector (a card put above a page without animation must be caught).
Playwright comes from `playwright`, or `playwright-core` in `PW_MODULES` with Chromium from its
cache. A new app adds its pages and interactions to the script's `SCENARIOS`. Run it before saying a
visible change is done; the output must be all zeros.

## 10. Components

| Component                                                                | Use it for                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AppShell`                                                               | The frame of every signed-in page (rail / bottom bar / hub / top bar)                                                                                                                                                                                                                                                                                                                                                             |
| `AppMark`                                                                | The app's mark: rail, sign-in, empty states                                                                                                                                                                                                                                                                                                                                                                                       |
| `M3Dialog`                                                               | A short task; `sheet` (or `wide`) for a long one, a large floating card on a phone; `no-close` for confirmations                                                                                                                                                                                                                                                                                                                  |
| `M3FullscreenDialog`                                                     | A long form: full screen on a phone (Close on the left, title, confirming action on the right); on a computer it IS the normal popup (`M3Dialog medium`, 720 px): title and close button at the top, Cancel and the same action at the bottom. `beforeClose` (discard check) works in both, and `M3Dialog` takes it too                                                                                                           |
| `ConfirmDialog` + `confirmDelete()` / `confirmAction()`                  | Before deleting or anything that can't be undone                                                                                                                                                                                                                                                                                                                                                                                  |
| `AppSnackbar` + `toast()` / `toastError()`                               | After an action; with an action ("Undo"); `sticky` for progress                                                                                                                                                                                                                                                                                                                                                                   |
| `v-tip` (`lib/tooltip.ts`)                                               | The name of an icon-only button (always), a short hint; never the browser's `title`. Shown on mouse hover and keyboard focus only, never after a tap on a touch screen                                                                                                                                                                                                                                                            |
| `M3Menu`                                                                 | Secondary actions of a card or page (overflow ⋮)                                                                                                                                                                                                                                                                                                                                                                                  |
| `M3Select`                                                               | Choosing one of many (replaces `<select>`); `searchable` for long lists, `compact` in a toolbar (a 40 px tonal pill, its label read out), `placeholder` (on-surface-variant) for a choice that starts empty. The menu is at least the field's width and grows to its longest option (320 px at most), one line each (a cut name gets a tooltip), 16 px inside the screen; Escape closes only the menu, never the dialog around it |
| `.segmented`                                                             | Choosing one of 2–4 options, all visible                                                                                                                                                                                                                                                                                                                                                                                          |
| `.btn-group`                                                             | 2–4 related actions side by side (Extrude / Retract / Stop, Load / Unload): connected, `role="group"` with an `aria-label`                                                                                                                                                                                                                                                                                                        |
| `SwitchRow` / `M3Switch`                                                 | An on/off option (the whole row toggles)                                                                                                                                                                                                                                                                                                                                                                                          |
| `M3Slider`                                                               | A value on a range (volume, swing): v-model, `min`/`max`/`step`, `valueText` read out, arrows and Home/End; `change` once it settles. Never `<input type="range">`                                                                                                                                                                                                                                                                |
| `AppTabs`                                                                | Sections of a page                                                                                                                                                                                                                                                                                                                                                                                                                |
| `TabPanels`                                                              | The content under `AppTabs`: old panel fades out, new one fades in, the height follows on a spring (never jumps when a long tab gives way to a short one)                                                                                                                                                                                                                                                                         |
| `.tf`, `.field`, `.step-tile`                                            | Text input, the page's main search, a counter                                                                                                                                                                                                                                                                                                                                                                                     |
| `DurationPicker`, `MinutesChoice`, `CustomChoice`, `DurationDialog`      | Durations and amounts: presets plus "Custom"                                                                                                                                                                                                                                                                                                                                                                                      |
| `StatTiles`                                                              | A few numbers at a glance, one `hero`                                                                                                                                                                                                                                                                                                                                                                                             |
| `SkeletonBlock`                                                          | A card loading (`rows`, `lines`, `tiles`, `item`: a list card's exact height)                                                                                                                                                                                                                                                                                                                                                     |
| `LoadSwap`, `useLoadState`                                               | Network data loading: the skeleton only after 300 ms, at least 500 ms, a cross-fade, never on a refetch (§11)                                                                                                                                                                                                                                                                                                                     |
| `ShapeLoader`                                                            | Waiting in place; `small` inside a button, `contained` on a surface                                                                                                                                                                                                                                                                                                                                                               |
| `ProgressBar`                                                            | A share done (0..1, or `max`); `null` sweeps while the amount is unknown                                                                                                                                                                                                                                                                                                                                                          |
| `NumField`                                                               | A number: comma or dot, `integer`, `min` / `max` with an error line, empty = no value (`required`: "Enter a number")                                                                                                                                                                                                                                                                                                              |
| `M3Fab`                                                                  | The page's main action, bottom right; the page and the snackbar make room for it                                                                                                                                                                                                                                                                                                                                                  |
| `M3Player`                                                               | Every video or audio: M3 controls instead of the browser's                                                                                                                                                                                                                                                                                                                                                                        |
| `ViewerStrip`                                                            | The viewer's neighbours: tap, slide along them (used by `MediaViewer`)                                                                                                                                                                                                                                                                                                                                                            |
| `UploadQueueList`                                                        | The upload queue: each file's state and progress, with its actions                                                                                                                                                                                                                                                                                                                                                                |
| `StorageCard`, `NextcloudDialog`, `TelegramDialog`                       | Settings → Connections (optional feature)                                                                                                                                                                                                                                                                                                                                                                                         |
| `AccountMenu`                                                            | The account at the end of a top bar (main page) or an editor's bar: who is signed in, with `storage` each connected storage's space (Telegram unlimited, a star by the favorite); the app keeps its title in the Launcher (`launcherBrand`)                                                                                                                                                                                       |
| `RollingText`                                                            | A clock or count that changes every second                                                                                                                                                                                                                                                                                                                                                                                        |
| `PushControl`                                                            | Settings → Notifications; `settings.pushDetailsDefault` (and the server's `notifyRouter({ detailsDefault })`) when "Show details" starts on                                                                                                                                                                                                                                                                                       |
| `AppLockScreen`, `AppLockSettings`, `SetPinDialog`                       | PIN and biometric app lock                                                                                                                                                                                                                                                                                                                                                                                                        |
| `AccessCard`                                                             | Settings → Access, for admins                                                                                                                                                                                                                                                                                                                                                                                                     |
| `ApiTokensCard`                                                          | Settings → Account → API tokens (optional: `settings.tokens`): name and scopes, shown once with Copy, last used, Revoke                                                                                                                                                                                                                                                                                                           |
| `SettingsPage` (`AppearanceCard`, `AppCard`, `AboutCard`, `AccountCard`) | The settings page of every app, in tabs at `/settings/<tab>`: General (Appearance, App, the app's cards, About last), the app's own tabs, Account (sign-in, notifications, app lock), Admin (admins only: Access, the app's admin cards)                                                                                                                                                                                          |

## 11. Feedback

- **Snackbar**: bottom center, 24 px from the bottom (96 px on a phone, above the bar), inverse
  colors (`--on-surface` on `--surface`), error in `--ec`. 4 s, 7 s for an error, until replaced
  when `sticky`. One at a time: the next replaces it.
- **Confirm before deleting**: title "Delete <the thing>?", text saying what goes with it or
  "This can't be undone.", actions Cancel (text) and Delete (filled, `--error`). Never a browser
  `confirm()`.
- **Empty state**: a card with the mark (72 px), a short `h2` ("No items yet"), one sentence on
  what to do, and the action when there is one.
- **Loading**: a skeleton shaped like what comes (keeps the height), drawn by `LoadSwap` (below); a
  small shape loader in the button that was pressed (the button stays, disabled).

### When a skeleton, and how

A skeleton is for the **first load of network data** for a card, a list or a page part that takes
time: the songs list, a page opened by its address, an invite, a dialog's list fetched on open.
**Never** for:

- data that is local or already here: IndexedDB, a store filled earlier, something computed in the
  browser (a rhyme list, a count), a saved copy from the service worker: show it at once;
- a **refetch** or a background refresh of data already shown: keep the old content (dim it if it
  matters) until the new one is in; a list shown once is kept in a module-level store so coming back
  to the page shows it at once and refreshes it quietly;
- very small content (a name, a count, one or two short rows): leave the place empty or keep the
  text that was there;
- a dialog that opens with its data, or waits for it before opening: no skeleton inside it.

Timing, the same in every app (`lib/loadTiming.ts`):

| Rule    | Value                                                                                                      |
| ------- | ---------------------------------------------------------------------------------------------------------- |
| Delay   | Nothing for **300 ms** (`SKELETON_DELAY`); the skeleton's place is kept, invisible, so nothing below moves |
| Minimum | Once shown, the skeleton stays **500 ms** at least (`SKELETON_MIN`): it never flashes                      |
| Swap    | Cross-fade (skeleton out 200 ms `--ease`, content in 280 ms `--ease-decel`), then the height glides        |
| Refetch | Never again once the content is shown; only a new subject (another id: a new `:key`) waits again           |
| Reduced | Same timing, no fade, no glide                                                                             |

Use **`LoadSwap`** (`:ready`, a `skeleton` slot, the content in the default slot); it draws all of
the above (`:glide="false"` inside a `HeightGlide`; `:delay="0"` in a dialog that already waited for
its data before opening). `useLoadState(source)` (`lib/loadState.ts`) gives the same `phase` (`wait`, `skeleton`,
`content`) for markup of your own. Size the skeleton **like the real content**: the same rows
(`SkeletonBlock` `item` is a list card's exact height, `rows` the height of `.row` rows), as many as
usually come (the count seen last time when there is one), in the same cards. Never a hand-made card
frame around a skeleton that shows before the bars do: the frame is part of the skeleton slot.

- **Errors**: the server's `detail` goes to `toastError()` as is: servers write messages for
  people (see §14).
- **Offline**: the red icon in the top bar; a page showing a saved copy says so in a red note:
  "Saved copy from 5 min ago: changes need a connection."

## 12. Forms

- Filled M3 fields (`.tf`): label above the value in primary, 2 px line under it turning primary
  on focus. Inside a dialog or a section they go one surface step up (`--schh`).
- Group fields under a `.sec-label` (icon 18 px + 13 px label) or in `FormSection`s.
- One option = one `SwitchRow` (whole row toggles, icon 20 px, label and hint).
- A choice among few: `.segmented`; among many: `M3Select`. When the options need a sentence each,
  or don't fit across a phone, use `M3Select` with `hint`s; an option that isn't available stays
  in the list, greyed (`disabled: true`), its hint saying why.
- A rule that can only get stricter: show the forbidden options disabled at 38 % opacity, not
  hidden.
- Validate on the server too; its message is shown as is.

## 13. Icons

Material Symbols **Rounded**, self-hosted subset (the app's `src/assets/fonts`, built by the kit's
`tools/build-icons.sh` from the kit's names in `lib/icons.ts` and the app's in `web/src/icons.ts`).
Add a name to the app's `icons.ts`, run `npm run icons`.
Never draw an icon in code, never an emoji.

- Sizes: 22 px default, 18 px in buttons, 20 px in rows, switch rows and form sections, 16 px in
  chips; 26 px in the hub menu, 30 px on the hub.
- **Outlined** by default; **filled** for the current section, a chosen state, the app glyph.
- Every icon-only button has an `aria-label` and a `v-tip`. No `aria-haspopup` on one (a ⋮ menu):
  Chrome on Android then treats it as a pop-up button and drops its label from what the phone reads
  out (`content-desc`); `aria-expanded` already says the menu is open.

## 14. Writing

- Sentence case everywhere ("Add an item", not "Add An Item"); the brand alone is in capitals.
- Short and plain, second person, present tense. No "please", no exclamation marks, no jargon.
- Buttons say what they do with a verb ("Save", "Send test", "Refresh all"); confirmations repeat
  the verb ("Delete this item?" → "Delete").
- Messages end with a period; they say what happened and what to do ("Too many requests, wait a
  moment.", "This browser is no longer subscribed. Turn notifications on again.").
- Prefer a colon to a dash to explain ("Saved copy from 5 min ago: changes need a connection.").
- Hints under an option say what it does, in one line.
- **Not verbose**: say it once, with the fewest words that keep the meaning. Cut what the label,
  the title or the screen already says, explanations of how the app works inside, "this device",
  "in the browser", "then come back", "it should show up", reassurance and examples that repeat the
  rule. A hint or a note aims for one short line (about 60 characters), a snackbar for the outcome
  alone ("Saved."), a confirmation for the consequence only ("This removes the PIN and signs you
  out."). Long explanations belong in docs, not in the interface.
- Notifications: the app's name and a neutral line by default ("Something changed"); details
  only when the person turned "Show details" on.
- The app's language is the app's (Pogo-utils is in French, with "tu"); code comments are in
  English.

## 15. PWA and offline

- `web/public/sw.js` precaches the page and every build file it loads (scripts, styles, fonts):
  the app opens offline after one visit. Navigation: network first, the cached page offline.
  Hashed build files: cache only. Other static files: network first.
- `OFFLINE_API` lists the API answers worth reading offline (network first, the last copy kept
  with its time). Offline, the copy comes back marked (`x-offline-copy`); `savedCopies` in
  `lib/api.ts` tells the page. Signing out deletes them (`CLEAR_PRIVATE`).
- Updates: the new service worker waits; Settings → General → About shows "Update ready." and Reload; nothing reloads by
  surprise. A native shell (a Capacitor APK) has no service worker: it passes `updates` at install
  (`githubReleaseUpdater`, its GitHub releases) and About checks there, offering Install for a newer
  version or Open releases when the app can't read them (a private repository).
- Push: `PushControl` subscribes this browser; the server sends with `notifyUser()`; a tap opens
  the notification's page in an open window of the app.
- Install: the browser's prompt is kept and offered by an "Install app" button (phone top bar,
  Settings → App); iOS gets "Share, then Add to Home Screen".

## 16. Inside the Launcher

The Launcher (beedywool-vibecoded/launcher) shows apps in frames, each with its own service
worker. For an app to work inside it:

- **`LAUNCHER_ORIGIN`** on the server: the app then allows that origin in `frame-ancestors`, drops
  `X-Frame-Options: DENY`, and shares the permissions it uses with it (`Permissions-Policy`:
  camera, passkeys, Bluetooth…). Every permission the app uses must be listed with `selfAnd`.
- **Same site**: put the app and the Launcher on subdomains of one domain (`app.example.com`,
  `launcher.example.com`): sign-in cookies then work in the frame. Sign in once with "Open in the
  browser".
- **Theme**: the theme bridge in `lib/theme.ts` (already in the template).
- **No title**: the Launcher's bar already names the app, so inside it the top bar drops the
  wordmark (`AppShell.vue`, `isFramed()`), and the whole top bar when it has nothing else to show
  (the red offline icon brings it back). Opened directly or installed, the title stays. The
  exception: an app with an account menu (`AccountMenu`, its storages' space) in its top bar keeps
  its title in the Launcher too (`AppShell`'s `launcherBrand`).
- Don't send `Cross-Origin-Opener-Policy: same-origin` (it breaks popups opened from the frame).
- Notifications are turned on in the app opened directly (a frame can't ask for that permission).

## 17. Accessibility

- Focus is always visible: 3 px `--primary` outline, 2 px offset (`:focus-visible`).
- Touch targets are at least 40 px; no blue tap highlight (the state layer shows the press).
- Roles: a button group is a `radiogroup` of `radio`s with `aria-checked`; a toggle row is a
  `label` around a switch; dialogs are native `<dialog>` (focus trap, Escape).
- Every image has `alt` (empty when decorative); every icon is `aria-hidden`.
- Reduced motion is honored everywhere (§7).
- Colors meet contrast through the M3 roles: never put `--on-sv` text on `--sch`-or-darker at
  small sizes for something essential.
