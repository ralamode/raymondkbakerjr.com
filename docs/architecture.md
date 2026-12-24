# Architecture

A one-page static site. The interesting decisions are about what is _absent_, and those are recorded
in [decisions/](./decisions/README.md).

## System shape

```mermaid
flowchart LR
  author["Content edit<br/>src/pages/index.astro"] --> pr["Pull request"]
  pr --> ci["GitHub Actions<br/>format · links · gitleaks<br/>build · audit · a11y"]
  pr --> preview["Vercel preview<br/>noindex"]
  ci -->|green| merge["Squash to main"]
  merge --> build["Vercel static build<br/>astro build"]
  build --> edge["Vercel Edge Network"]
  edge --> visitor["Visitor<br/>HTML + CSS, no JS"]
  visitor -.->|contact| linkedin["LinkedIn"]
```

There is no server, no database, no session, no API, and no secret. A request for any page is a
static file served from a CDN. The contact path leaves the system entirely
([ADR-0003](./decisions/0003-defer-contact-form.md)), which is why the diagram has no inbound arrow
other than the visitor's.

## Layers

| Layer     | Choice                                        | Rationale                                                                                    |
| --------- | --------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Content   | Inline in the page or component it belongs to | Two pages. A data layer between an author and two files would be indirection, not structure. |
| Templates | Astro components, static output               | Zero runtime JavaScript by default. See [ADR-0001](./decisions/0001-astro-static-first.md).  |
| Styles    | Plain CSS, custom-property tokens             | A one-page site does not amortize a framework's bytes or its learning cost.                  |
| Build     | `astro build` → `dist/`                       | Fully static. No SSR adapter.                                                                |
| Hosting   | Vercel, Git integration                       | See [ADR-0002](./decisions/0002-vercel-static-hosting.md).                                   |
| Contact   | LinkedIn                                      | See [ADR-0003](./decisions/0003-defer-contact-form.md).                                      |

## Performance budget

Enforced in CI by `pnpm audit:dist`, not by review. Every assertion below has been seen to fail.

| Budget                                  | Limit                                   |
| --------------------------------------- | --------------------------------------- |
| Client JavaScript on `/`                | **0 bytes**                             |
| HTML + CSS + fonts on `/`, uncompressed | **≤ 60 KB**                             |
| Webfonts                                | **0** — system font stack only          |
| Third-party origins                     | **0**                                   |
| Images                                  | Intrinsic `width`/`height` on every one |

The budget is deliberately structural. Measuring Lighthouse Performance on a zero-JavaScript static
page reports the CI runner's mood, not the site's quality; asserting that no JavaScript shipped and
that the page is under 60 KB catches the regressions this site can actually suffer. There is no
field Core Web Vitals data, and there will not be, because third-party analytics is a non-goal —
that trade-off is accepted, not overlooked.

## What the homepage is for

The homepage says who its owner is, draws the career as one line with the detail behind each stop,
and points at where to go next. There is no separate about page: it would say the same things twice.
`/about` redirects to the homepage, temporarily, because the path may be wanted again.

**The career path is interactive without JavaScript.** It has two layouts, and the switch between
them, at 48rem, is where six labelled columns stop fitting rather than the size of any device.

- **Wide:** each stop is a native radio button. Hovering previews a chapter, and choosing one keeps
  it open. The browser supplies the state, the arrow keys and the screen-reader semantics that a
  scripted tab list would have to rebuild. The buttons are a named group, and each is described by
  its chapter's summary, so a screen reader says what a stop is about as it is reached.
- **Narrow:** the chapters are a row of cards that snaps as it is swiped, under a smaller drawing
  whose stops are links to them. Every card is in the document at full length, so nothing depends on
  the gesture.

On paper, and in a wide browser without `:has()`, every chapter is listed instead.

**One piece of motion, and it carries information.** The printer nozzle, the printed line, the
shaded ground under it and the underline all mark the current chapter, and all are computed from its
position, so they arrive together. On a wide screen that position is animated to the chosen stop. On
a narrow one it is the scroll position of the cards, read by a CSS scroll timeline, and the cards
begin one place ahead and slide back as the page scrolls to them, which shows that they move. A
swipe ends that slide, so the card it brings in comes to rest in its place. The reader's scrolling
drives this, so nothing plays by itself. With reduced motion the positions are the same, without the
travel or the slide. A browser without scroll timelines shows a plain line above the same cards. The
path sits in a full-width band of one colour, the same in both colour schemes.

**The GitHub graph is fetched when the site is built, not when it is read.** The build reads the
public page fragment GitHub draws its own profile graph from and writes a static SVG, so there is no
token, no third-party proxy, and no request from the visitor's browser. Two consequences are
accepted:

- The graph is as fresh as the last deploy.
- That fragment is not a documented API. If it cannot be read the build logs a warning and leaves
  the graph out, so a deploy never depends on it. The browser tests assert that it is present, so CI
  is where a format change shows up.

Several things a portfolio usually needs are still absent on purpose: no `src/data/`, no routing
library, and no page that exists to pad the site out.

### When the layout arrived

`src/layouts/BaseLayout.astro` holds the document head, the palette, the type scale and the content
column. This document previously argued **against** a layout, on the grounds that a wrapper around a
single page is a layer with nothing to share. That was right while there was one page, and it
stopped being right when `/about` arrived: the alternative is now two copies of the palette and the
base type, and two copies of a thing drift. `/about` has since been folded into the homepage. The
layout stays, because more pages are planned and putting it back costs more than keeping it.

The reasoning is recorded rather than quietly reversed, because the rule it illustrates outlives the
decision: **an abstraction is introduced when a second caller makes it cheaper than the duplication,
not when it is first imagined.**

A **Contact** link is planned, and will sit after LinkedIn pointing at a `/contact` page. Nothing is
reserved for it in advance: no placeholder markup, no route, no styling hook. See
[ADR-0003](./decisions/0003-defer-contact-form.md) and M2 in [plan.md](./plan.md).

## Sharing and discovery

The shared head uses the configured canonical origin for page URLs and the one static social card.
Open Graph and X card metadata are emitted at build time: neither the social image nor a script is
loaded into the visible page. The homepage describes its owner with a small, non-executable
Schema.org `Person` JSON-LD record, using only the public profile links already on the page. The
favicon and touch icon are separate from the social card.

`public/sitemap.xml` contains the canonical homepage only, not the historical `/about` redirect.
`robots.txt` points crawlers at it. When a canonical page is added, update the sitemap in the same
change; the build-output audit checks that it agrees with the built pages. Preview indexing is a
hosting concern (`X-Robots-Tag: noindex`, M1-6b), not a crawl prohibition in `robots.txt`. The audit
also runs negative tests against temporary copies of the build, so the metadata checks have to
reject a broken artifact without modifying the deployable one.

## Why a React island is not here yet

React is not a dependency of this project. It is added only alongside the first island that
justifies it, and that justification has to name three things in the PR: the concrete interactive
behavior, the hydration cost measured against the byte budget above, and the no-JavaScript fallback.
Absent any of the three, the answer is no. Installing a framework to demonstrate familiarity with
it, on a page that needs no framework, demonstrates the opposite.

## Deployment and rollback

- `main` → Vercel production. Every PR → a Vercel preview carrying `X-Robots-Tag: noindex`.
- **Rollback is instant:** promote the previous deployment in the Vercel dashboard. There is no
  migration, no cache to warm, and no state to reconcile, which is a direct benefit of the static
  choice.
- Post-deploy verification is manual and short: every external link, the resume download, and the
  page at 320px. External links are not checked in CI because that would make the build depend on
  someone else's uptime.
