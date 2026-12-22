# Vibe Arcade

A lightweight, offline-first TypeScript Progressive Web App (PWA) hosting simple pocket arcade games built for mobile and desktop browsers.

## Features

- **Offline-first PWA**: Built with Vite, strict TypeScript, and `vite-plugin-pwa` (installable manifest, maskable/Apple touch icons, auto-updating service worker).
- **Extensible game hub**: Hash-routed selector (`#/` and `#/play/<id>`) backed by a small `GameModule` interface and registry.
- **Proof-of-concept Snake**: Pure grid engine with 2-step turn buffering, tail-vacation handling, progressive speed curve, HiDPI Canvas 2D renderer, touch swipe + on-screen D-pad + keyboard controls, auto-pause on tab/window blur or backgrounding, and persisted high scores.
- **Safe local persistence & audio**: In-memory session fallback when `localStorage` is blocked or full, plus optional Web Audio cues and subtle haptics gated by a persistent mute toggle.

## Scripts

| Command                | Description                                                   |
| ---------------------- | ------------------------------------------------------------- |
| `npm run dev`          | Start the Vite development server                             |
| `npm run build`        | Typecheck and build the production bundle into `dist/`        |
| `npm run preview`      | Serve the production build locally                            |
| `npm run typecheck`    | Run `tsc --noEmit` with strict settings                       |
| `npm run lint`         | Run ESLint (`strictTypeChecked` for TypeScript files)         |
| `npm run format`       | Format files with Prettier                                    |
| `npm run format:check` | Check formatting with Prettier                                |
| `npm run test`         | Run unit tests once with Vitest (Node environment)            |
| `npm run check`        | Run `format:check`, `lint`, `test`, and `build` (incl. `tsc`) |

GitHub Actions (`.github/workflows/ci.yml`) runs `npm run check` on pushes and pull requests targeting `main`.

## Adding a New Game

1. Create a folder under `src/games/<your-game>/` with your game logic, DOM-free unit tests, and view.
2. Export a `GameModule` implementing `id`, `title`, `tagline`, `controlsSummary`, `accentColor`, `createPreview()`, and `mount(container, context)` (see `src/games/types.ts` and `src/games/snake/index.ts`).
3. Ensure `mount()` returns a `{ unmount() }` handle that cancels animation frames, disconnects observers, and removes all event listeners.
4. Register the module in `GAMES` inside `src/games/registry.ts`.

## Deployment

Vite uses `base: './'`, and the PWA manifest sets `start_url: './'` and `scope: './'`, so `dist/` can be deployed directly to either a domain root or a subpath host such as GitHub Pages (`/vibe-pwa/`).

- Hash routing (`#/play/<id>`) avoids requiring server-side rewrite rules for deep links.
- Serve subpath deployments with a trailing slash (e.g., `https://<user>.github.io/vibe-pwa/`) so relative `./` asset, icon, manifest, and service-worker URLs resolve within the subpath.
