# Trattoria Moderna – design contract (for app.js)

`styles.css` `@import`s `theme.css` (works offline / file://). Dark theme follows `prefers-color-scheme`;
force with `<html data-theme="dark|light">`. All colours below are AA-checked in both themes.
Fonts: system stacks only (`--font-display` = Iowan/Palatino/Georgia, no webfonts bundled). `index.html` should add
`<meta name="theme-color" content="#b94623">` (optional; also `media`-split dark `#1b1411`) – Frontend-2 owns that file.

## Variables
Colour: `--cream --cream2 --card --surface --ink --muted --terra --terra-hi --terra-d --terra-l --olive --olive-d --olive-l --gold --gold-d --gold-l --line --bad --bad-l --bad-line --on-terra --on-olive --focus --flag-white`
Other: `--r --r-sm --font-display --font-body --shadow --shadow-lg --glass --glass-line --tab-bg`
Use `--on-terra` / `--on-olive` for text on terra/olive fills (white in light, dark in dark). Never hard-code `#fff` for surfaces; use `--surface`.

## Classes
Existing (unchanged names): `.card .btn(.ghost,.block) .chip .opt .tile .tray .fb(.ok,.no) .note .progress .donut .donut-wrap .legend .dot .stat .tiles-row .bars .col .stack .kinds .streak`.
Added state classes on `.opt`: `.correct`, `.wrong`.

| Feature | Markup |
|---|---|
| Hero card | `<section class="hero"><div class="eyebrow">Zin van de dag</div><p class="it">Buongiorno!</p><div class="tr">Goedemorgen</div><div class="hero-actions">…wave-btn…</div>` + optional `<svg class="hero-art">` illustration |
| Waveform button | `<button class="wave-btn" aria-label="Beluister"><span class="wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>Luister</button>`; add `.playing` (or `aria-pressed="true"`) to animate |
| Tab bar | `<body class="has-tabbar">` … `<nav class="tabbar" aria-label="Hoofdmenu"><button class="tab" aria-current="page"><svg viewBox="0 0 24 24" aria-hidden="true">…</svg>Leren</button>…</nav>` (3–5 tabs; fixed, safe-area aware) |
| Correct / wrong | add `.bounce` / `.shake` to the element (remove on `animationend` to replay); `.opt.correct`, `.opt.wrong` |
| Streak flame | `<span class="streak hot"><span class="flame"><svg viewBox="0 0 24 24"><path fill="#e2751f" d="M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-4 2-7 2 1 3 2 4-5z"/><path fill="#f2c230" d="M12 12c1 2 3 3 3 5a3 3 0 0 1-6 0c0-2 2-3 3-5z"/></svg></span>5 dagen</span>` |
| SVG donut | `<div class="donut-box"><svg class="donut-svg" viewBox="0 0 36 36"><circle class="track" cx="18" cy="18" r="15.9" pathLength="100"/><circle class="arc" cx="18" cy="18" r="15.9" pathLength="100" stroke-dasharray="72 100"/></svg><span class="donut-val">72%</span></div>` (stroke width is set in CSS in viewBox units; the legacy conic `.donut` still works) |
| Horizontal bar | `<div class="hbar"><i style="width:60%"></i></div>` |
| Vertical bars | `<div class="vbars"><div class="vbar today"><i style="--h:70%"></i><span>Ma</span></div>…</div>` |
| Illustrations | `<svg class="illus [sm|lg]" viewBox=…>` centred; see snippets |

### Illustration snippets (inline, copy into app.js)
Lemon:
`<svg class="illus" viewBox="0 0 64 64" aria-hidden="true"><ellipse cx="32" cy="36" rx="22" ry="16" transform="rotate(-20 32 36)" class="c-lemon"/><path class="c-leaf" d="M34 14c8-6 18-4 20 2-8 4-16 4-20-2z"/></svg>`
Coffee cup:
`<svg class="illus" viewBox="0 0 64 64" aria-hidden="true"><path d="M12 26h34v10a14 14 0 0 1-14 14h-6a14 14 0 0 1-14-14z" fill="#fffaf0" stroke="#3a2a20" stroke-width="3"/><path d="M46 29h4a6 6 0 0 1 0 12h-5" fill="none" stroke="#3a2a20" stroke-width="3"/><path d="M20 26h18" stroke="#6b3a1f" stroke-width="5"/><path d="M22 18c-3-4 3-6 0-10M32 18c-3-4 3-6 0-10" fill="none" stroke="#b94623" stroke-width="2.5" stroke-linecap="round"/></svg>`
Vespa:
`<svg class="illus lg" viewBox="0 0 120 70" aria-hidden="true"><circle cx="26" cy="54" r="10" fill="#3a2a20"/><circle cx="96" cy="54" r="10" fill="#3a2a20"/><path d="M20 50c0-18 14-26 32-26h14c8 0 12 6 12 14v14H40z" fill="#5a9aa5"/><path d="M82 38l8-24h8" fill="none" stroke="#3a2a20" stroke-width="4" stroke-linecap="round"/><rect x="44" y="20" width="24" height="8" rx="4" fill="#b94623"/></svg>`

## Motion & a11y
`prefers-reduced-motion` disables all transitions/animations (feedback classes then rely on `.correct/.wrong` colours – keep text feedback in `.fb`). Focus ring uses `--focus`. Tap targets ≥ 56px for buttons/tabs.

## Back-ups & toast (styles.css)
- `.backup-list` > `.backup-item` (card row) > `.backup-meta` (bold line; extra `small`/`.muted`/2nd `span` = muted secondary line) + `.backup-actions` (`.btn` / `.btn.ghost`; wraps under meta <=480px).
- `.toast` fixed, bottom-centred above `.tabbar` + safe-area, hidden until `.show`; inverted colours (`--ink` on `--cream`) for AA in both themes; slide/fade disabled by reduced-motion. `.toast-close` = 44px dismiss button (put `&times;` inside, add `aria-label`).
