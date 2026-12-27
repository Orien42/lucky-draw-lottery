# 幸运摇号机 – notes for agents

Static site, no build step. Netlify publishes `public/`.

- `public/index.html` – markup, settings `<dialog>`
- `public/style.css` – all styling; sizes use `rem`, and root font size scales with the viewport for projection
- `public/app.js` – sections: settings/history, picking, audio, confetti (`fx`), ball tumbler (`globe`), reels, UI
- `public/sw.js` – offline cache, network-first with a 2.5s fallback. Add new files to `ASSETS` and bump `CACHE`
- `public/fonts/` – subset fonts

## Non-obvious decisions

- **Fonts are subsets.** `title.woff2` (ZCOOL QingKe HuangYou) only has the Chinese characters used in `index.html` and `app.js`. After changing headings, status or button copy, regenerate it via the Google Fonts CSS API `text=` parameter, or new characters fall back to a system font.
- `app.js` is a classic script, not a module, so the page also works from `file://`.
- Results are chosen with `crypto.getRandomValues` (rejection sampling) before the animation; reels are then solved to land on them. Animation never affects the outcome.
- "排除往轮已中号码" only applies when 不重复 is on. A round is recorded only after its reels stop.
- Reduced-motion disables ambient effects but keeps the reel roll, as it is the core function.
- Settings and history live in `localStorage` by design; there is no backend.
- UI copy is Simplified Chinese. No external runtime requests.
