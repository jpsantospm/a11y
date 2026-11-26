# no-e2e-html (eval fixture)

A static site for a small bakery in Portugal, for the general public. Plain HTML, no `package.json`, no tests, no CI, no lint. Served by opening the files or any static server.

Seeded defect: `menu.html` image has no `alt` (1.1.1).

Expected: public, private → **Full**. Detection: framework `html`, e2e `none`, lint `none`, ci `none`, and `app.start` plus `app.baseUrl` are asked (not detectable). Lint: no ESLint here; recommends html-validate with the gate-only `.htmlvalidate.a11y.json`, run via `npx --prefix <skill> html-validate` (no root `package.json`); the walk carries more. No `jsx-a11y`. The kit says a walk needs a way to serve the site and asks how.
