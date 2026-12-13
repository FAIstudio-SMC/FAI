# FAI STUDIO — homepage prototype

Editorial homepage for FAI STUDIO (architecture, interior design, curated furniture): a typographic cover with a continuous photographic collage, an opening sequence, a custom cursor and an interactive footer wordmark. Homepage only. No backend, CMS, commerce or deployment.

Design rationale, measurements, asset manifest and open items: **[docs/DESIGN.md](docs/DESIGN.md)**. Creative brief: [CLAUDE.md](CLAUDE.md).

## Requirements

- **Node.js ≥ 20.9** (Next.js 16 requirement). Node 24 LTS is recommended (`.nvmrc`). Node 18 will not run this project.
- Google Chrome, for the Playwright checks (or set `PW_CHANNEL=""` and run `npx playwright install chromium`).

## Run

```bash
npm install
npm run dev            # http://localhost:3000
```

The opening sequence plays once per browser tab session: reloading the same tab does not replay it. Open a new tab or a private window to see it again. It is skipped for deep links (`/#furniture`), with "reduce motion" enabled, and on Save-Data or 2g-class connections.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build / serve it |
| `npm run lint` | ESLint (flat config, `eslint-config-next`) |
| `npm run typecheck` | TypeScript, no emit |
| `npm run check` | lint + typecheck + build |
| `npm run images` | Regenerates web masters, crops, tones, the logo mask and the app icon from the originals in `public/images/` |
| `npm run test:e2e` | Playwright checks (builds and starts on port 3100; set `BASE_URL` to reuse a running server) |
| `npm run shots` | Writes visual evidence to `docs/evidence/v2/` |
| `node scripts/capture-evidence.mjs <dir> --base=<url>` | Before/after stills and interaction videos (opening, gallery, cursor, footer) |

### Review switches

- `/?smooth=0`: disable Lenis smooth scrolling for comparison (it is on by default for desktop mouse and trackpad).
- V1 is preserved as the local Git tag `v1-baseline`; compare with `git diff v1-baseline`.

## Structure

```
src/
  app/                 layout (fonts, metadata, pre-paint intro decision), page, globals
  styles/              tokens.css · typography.css · layout.css · fonts.ts
  content/             site.ts (copy, nav, placeholders) · photos.ts (image manifest, alt text)
  lib/                 gsap.ts (single plugin registration) · pointer.ts (shared pointer store)
  components/
    intro/             OpeningSequence
    header/            SiteHeader (provisional; isolated for replacement)
    hero/              HeroCover (cover canvas + collage) · Masthead (fitted H1)
    sections/          StudioStatement · ArchitectureShowcase · InteriorsShowcase
                       FurnitureCollection · Consultation
    footer/            SiteFooter · FooterWordmark
    cursor/            CustomCursor
    motion/            ScrollChoreography (declarative data-attribute motion)
                       SmoothScroll (Lenis on GSAP's ticker; desktop pointer only)
    media/ ui/ brand/  EditorialImage · ArrowLink · ChapterLabel · BrandLogo
  assets/              generated web masters (photos, logo mask)
scripts/optimize-images.mjs
tests/                 acceptance.spec.ts · visual.spec.ts
docs/                  DESIGN.md · evidence/
```

Sections are server components. Only the intro, header, masthead fitter, cursor, footer wordmark and the scroll choreography run on the client. Scroll motion is declared with data attributes (`data-reveal`, `data-drift`, `data-parallax-inner`) and is progressive enhancement: with reduced motion, without JavaScript, or after any setup error, the fully composed static page remains.

## Before any deployment

- **Fonts:** `public/fonts/*.woff2` are evaluation copies with unverified licences. Replace them with licensed webfonts and update `src/styles/fonts.ts`. They are git-ignored.
- **Reference material:** `assets/references/` (recordings, screenshots) is design study only and git-ignored.
- **Imagery:** every photograph is temporary reference material, not FAI work or products. `int-02.jpg` is intentionally unused (it shows commercial signage and a passer-by).
- **Placeholders:** contact details, social links, the privacy policy, product names and materials are marked "Placeholder" in the interface.
- **Logo:** a vector master is still needed; the raster mask is a stopgap.
