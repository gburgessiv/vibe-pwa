# Vibe Arcade

> [!NOTE]
> **100% vibe-coded:** Every line of code, asset, puzzle generator, test, and doc in this repository was written by AI with human direction and review. Use at your own risk.

A lightweight, offline-first TypeScript Progressive Web App (PWA) hosting simple pocket arcade games built for mobile and desktop browsers.

## Features

- **Offline-first PWA**: Built with Vite, strict TypeScript, and `vite-plugin-pwa` (installable manifest, maskable/Apple touch icons, and service worker caching with a non-intrusive update banner to apply new versions on demand without interrupting gameplay).
- **Extensible game hub**: Hash-routed selector (`#/` and `#/play/<id>`) backed by a small `GameModule` interface and registry.
- **Proof-of-concept Snake**: Pure grid engine with turn buffering (2 single turns, up to 3 with a queued pair), tail-vacation handling, progressive speed curve, HiDPI Canvas 2D renderer, touch swipe + on-screen D-pad + keyboard controls, a `2×` Queue toggle (`Q`) for turn pairs, an `Auto` autopilot mode (with per-tick manual override and high-score opt-out), a `1×`/`2×`/`5×`/`10×` speed selector, auto-pause on tab/window blur or backgrounding, and persisted high scores.
- **Brick Shuffle**: Original 6×6 sliding-block puzzle game with 1,450 prebuilt BFS-verified puzzles (200 Easy, 500 Medium, 750 Hard) featuring variable `1×1`–`1×3` target bricks, smooth pointer dragging + keyboard controls, Undo/Reset/Hint, optimal-par tracking, and a scrollable Level Picker.
- **Block Fit**: 10×10 polyomino line-clearing puzzle with 19 normalized shapes, streak bonuses, touch-lifted drag ghost + tap-to-place + keyboard controls, and persisted best scores.
- **2048**: 4×4 tile-merging game with strict single-merge-per-turn rules, smooth transform-animated slides, 20-step Undo (session-only), swipe + keyboard controls, Keep Going past 2048, and persisted active board state and best score.
- **Minesweeper**: Classic mine-sweeping game with Easy (`9×9`, 10), Medium (`12×12`, 24), and Hard (`16×16`, 45) presets, 3×3 safe first click, Dig/Flag mode toggle (`D`/`F`) where tap/click uses the active mode on hidden cells (or chords a number) and hold/right-click uses the opposite, logic-based safe-tile Hint (`H`, disables best-time logging for that game), timer that auto-pauses when backgrounded, scrollable board well, per-difficulty best times, and cumulative win tracking.
- **Safe local persistence & audio**: In-memory session fallback when `localStorage` is blocked or full, plus optional Web Audio cues and subtle haptics gated by a persistent mute toggle.

## Scripts

| Command                    | Description                                                   |
| -------------------------- | ------------------------------------------------------------- |
| `npm run dev`              | Start the Vite development server                             |
| `npm run build`            | Typecheck and build the production bundle into `dist/`        |
| `npm run preview`          | Serve the production build locally                            |
| `npm run typecheck`        | Run `tsc --noEmit` with strict settings                       |
| `npm run lint`             | Run ESLint (`strictTypeChecked` for TypeScript files)         |
| `npm run format`           | Format files with Prettier                                    |
| `npm run format:check`     | Check formatting with Prettier                                |
| `npm run test`             | Run unit tests once with Vitest (Node environment)            |
| `npm run check`            | Run `format:check`, `lint`, `test`, and `build` (incl. `tsc`) |
| `npm run generate:puzzles` | Generate deterministic Brick Shuffle puzzle packs offline     |

GitHub Actions (`.github/workflows/ci.yml`) runs `npm run check` on pushes and pull requests targeting `main`.

## Brick Shuffle Puzzle Generator

Prebuilt puzzle packs live in `src/games/brick-shuffle/puzzles/{easy,medium,hard}.json` (200 Easy, 500 Medium, 750 Hard — 1,450 total, ~45.2 KB raw / `45,198` bytes) so builds do not re-run generation. Each puzzle is stored as `"<par>:<encoded>"`, where every block uses 2 ASCII chars (`t` for a `1×1` horizontal target, `h`/`H`/`v`/`V` for orientation & length 2/3, plus lowercase base-36 row-major cell index `0..35` / `0-9`, `a-z`; block 0 is always the horizontal target on row 2, with length 2–3 on Easy and 1–3 on Medium/Hard).

Requires Node 22.18+ (native TypeScript type-stripping). Reproduce `hard.json` or generate a fresh pack with:

```bash
npm run generate:puzzles -- --difficulty=hard --seed=3001 --count=750 --out=src/games/brick-shuffle/puzzles/hard.json
npm run generate:puzzles -- --help
```

Flags:

- `--difficulty` (required): `easy`, `medium`, or `hard`
- `--seed` (default `1`): initial unsigned decimal uint32 seed (`0..4294967295`)
- `--count` (default `100`): number of unique puzzles to generate within the pack
- `--out` (optional): output JSON filepath (prints JSON with `nextSeed` to stdout if omitted)
- `--help`: show CLI usage

Passing a previous pack's `nextSeed` via `--seed=<nextSeed>` continues the PRNG sequence; to guarantee zero cross-page duplicates across multiple packs, pass `exclude` programmatically to `generatePuzzlePack()` in `src/games/brick-shuffle/generator.ts`.

## Adding a New Game

1. Create a folder under `src/games/<your-game>/` with your game logic, DOM-free unit tests, and view.
2. Export a `GameModule` implementing `id`, `title`, `tagline`, `controlsSummary`, `accentColor`, optional `scoreLabel`, `createPreview()`, and `mount(container, context)` (see `src/games/types.ts` and `src/games/snake/index.ts`).
3. Ensure `mount()` returns a `{ unmount() }` handle that cancels animation frames, disconnects observers, and removes all event listeners.
4. Register the module in `GAMES` inside `src/games/registry.ts`.

## Deployment

GitHub Actions (`.github/workflows/deploy-pages.yml`) automatically runs `npm run check` and publishes `dist/` to GitHub Pages (`https://gburgessiv.github.io/vibe-pwa/`) on every push to `main` (and via manual `workflow_dispatch`), once GitHub Pages is configured with **Source: GitHub Actions** in repository settings.

Vite uses `base: './'`, and the PWA manifest sets `id: './'`, `start_url: './'`, and `scope: './'`, so `dist/` can be deployed directly to either a domain root or a subpath host such as GitHub Pages (`/vibe-pwa/`).

- Hash routing (`#/play/<id>`) avoids requiring server-side rewrite rules for deep links.
- Serve subpath deployments with a trailing slash (e.g., `https://gburgessiv.github.io/vibe-pwa/`) so relative `./` asset, icon, manifest, and service-worker URLs resolve within the subpath.

## Privacy & License

Vibe Arcade runs entirely offline/locally with zero external network calls, analytics, or cookies. Game progress and settings are stored only in your browser's `localStorage` under the `vibe-arcade:` prefix.

This repository is licensed under the [Apache License 2.0](./LICENSE). Third-party runtime and icon notices are listed in [`public/THIRD_PARTY_NOTICES.txt`](./public/THIRD_PARTY_NOTICES.txt) (copied to `THIRD_PARTY_NOTICES.txt` in `dist/`).
