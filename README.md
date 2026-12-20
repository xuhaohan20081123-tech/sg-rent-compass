# SG Rent Compass

一个零构建、双语（中文 / English）、移动优先的新加坡租房与地铁通勤规划器。无需账号、后端、API Key 或实时抓取：站点网络、枢纽预设、参考租金区间和检查清单均为本地静态数据。

A zero-build, bilingual (Chinese / English), mobile-first planning tool for renting in Singapore. Pick a home that overlaps 1-3 commutes, stress-test the quoted rent and move-in cost, launch pre-filled portal searches, and review a rental red-flag checklist. There is no account, backend, API key, or scraping.

## Local Preview

ES Modules require an HTTP origin. From the repository root, run:

```powershell
& 'C:\Users\xhh\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe' -m http.server 8000
```

Open [http://localhost:8000/](http://localhost:8000/). Any static server works, for example `python -m http.server 8000`, `npx serve .`, or VS Code Live Server. No install or build step is needed.

## What It Does / 功能

- **Overlap Finder / 通勤重叠搜索:** compares 1-3 commuters against a curated MRT graph, strict time caps, room type, budget, and region. Shows labelled near-matches when strict filters return none.
- **Fair-Rent & True Cost / 租金与真实成本:** compares a quote with an indicative station band, then estimates monthly utilities, Wi-Fi, aircon amortization, transport, stamp duty, upfront cash, and a 30% gross-income guideline.
- **Smart Search Links / 智能搜索外链:** builds pre-filled search links for PropertyGuru, 99.co, and Carousell, links to official HDB/URA rental information, and produces a copyable Xiaohongshu search phrase.
- **Red-Flag Checklist / 避坑清单:** 20 bilingual checks across four categories; progress is stored locally in `localStorage`.
- **Share / 分享:** synchronizes planner state to safe URL parameters, copies the link, and renders a 1080 x 1440 (3:4) PNG summary card on `<canvas>`.

The first visit opens a two-commuter demo: NUS within 35 minutes plus Raffles Place / CBD within 35 minutes, HDB common room, budget S$1,300, and a S$1,250 quote at Kent Ridge.

## Architecture / 架构

```text
index.html                 Static app shell, SEO/OG metadata, JSON-LD WebApplication
styles.css                 Mobile-first responsive UI and print-independent icon styles
src/
  app.js                   State, bilingual rendering, tabs, URL sync, localStorage, PNG export
  data/
    mrt.js                 94 stations, 116 adjacent edges, 6 MRT lines, 10 hubs, rent bands
    checklist.js           20 bilingual rental checks in 4 categories
    i18n.js                zh/en UI, tooltip, disclaimer, and share text dictionary
  core/
    commute.js             Graph builder, transfer-aware Dijkstra, overlap ranking
    cost.js                Fair-rent classification and true-cost formulas
    links.js               Safe HTTPS outbound links and URL-state encode/decode
  ui/
    map.js                 Inline SVG schematic MRT map and station selection
    card.js                Canvas 1080 x 1440 share-card renderer and downloader
guides/
  nus.html ntu.html smu.html cbd.html
tests/core.test.mjs        Node built-in core computation coverage
tests/deploy.test.mjs      Deployment config and SEO-origin coverage
robots.txt sitemap.xml     Search crawler metadata
_headers vercel.json       Static security/cache headers for Pages and Vercel
scripts/
  set-domain.mjs           Update only site-origin SEO URLs
  pack-upload.ps1          Build a clean production-only upload zip
LAUNCH_CHECKLIST.md        Concise Chinese launch checklist
```

All UI rendering uses DOM APIs such as `textContent` and `setAttribute`; no user-controlled string is assigned through `innerHTML`. External anchors use `target="_blank"` with `rel="noopener noreferrer"`. Query parameters are parsed with allowlists and clamped numeric ranges.

## Tests / 测试

If `node` is not on `PATH`, use the bundled runtime:

```powershell
& 'C:\Users\xhh\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe' --test tests/core.test.mjs tests/deploy.test.mjs
```

Or with a standard Node.js 20+ installation:

```powershell
node --test tests/core.test.mjs tests/deploy.test.mjs
```

## Data Disclaimer / 数据说明

This is a planning aid, not a live listings service, valuation, legal opinion, or tax opinion.

- **Commute estimates:** station-to-station ride minutes are rounded, manually curated off-peak estimates. Each line change adds a default 4-minute penalty. Hub presets add a separate estimated local-access time. Wait for buses, platform walks, delays, and exact building entrances are not modelled.
- **Indicative rent bands:** SGD monthly ranges for four room types are curated planning assumptions based on broad market ranges. They are not scraped listings and not official HDB or URA medians. Always verify current asking rents, comparables, and official statistics on the HDB/URA portals before signing.
- **Stamp duty estimate:** `Math.round(annualizedRent * 0.004 * leaseMonths / 12)`, corresponding to 0.4% of total rent for typical residential leases up to four years. Always verify the current IRAS rules and your actual lease.
- **Fair-rent label:** a quote within +/-10% of the reference-band midpoint is labelled `fair`; outside that band it is `below` or `high`. This is a rough conversation aid, not a valuation.
- **URL state:** planner parameters can be encoded in the URL for sharing. Treat shared links as untrusted input; decoding validates and clamps every field.

中文提示：通勤时间和租金区间均为离线估算或规划参考，并非实时房源、官方中位数或估价。签约前请通过 HDB、URA 及正规房源平台核实。

## Zero-Cost Deployment / 免费部署

The site is fully static. `_headers` and `vercel.json` provide matching security and cache headers. The canonical, Open Graph, sitemap, and robots URLs currently use `https://sg-rent-compass.pages.dev/` as the placeholder origin. See [LAUNCH_CHECKLIST.md](LAUNCH_CHECKLIST.md) for the shortest Chinese launch path.

### Cloudflare Pages

1. Run `.\scripts\pack-upload.ps1` to create `..\sg-rent-compass-upload.zip`, or push the folder to a Git repository.
2. For Direct Upload, drag the zip into Cloudflare Pages. For Git deployment, set **Build command** to empty and **Build output directory** to `.`.
3. Deploy. Cloudflare Pages applies `_headers` automatically.

### Vercel

1. Import the repository as a Vercel project.
2. Choose **Other**, leave the build command empty, and keep the output directory at `.`.
3. Deploy as a static site. `vercel.json` disables clean URLs so relative `*.html` links behave the same as on Cloudflare Pages. No environment variables are needed.

### Replace the Domain

Preview, then apply the final HTTPS origin to all SEO metadata:

```powershell
node scripts/set-domain.mjs https://your-domain.example --dry-run
node scripts/set-domain.mjs https://your-domain.example
```

Repack and upload again, or push the update if using Git deployment. The script leaves third-party links untouched.

### GitHub Pages

1. Publish the folder through a Pages branch or a static Pages workflow. No Node build step is needed.
2. If deploying to `https://<user>.github.io/<repo>/`, update canonical, Open Graph, `sitemap.xml`, `robots.txt`, and `guides/*.html` URLs to include the repository subpath.

## Sharing Card Notes / 分享图说明

The PNG export is 1080 x 1440 pixels (3:4). It lists the active commuters, top five stations with estimated commute minutes and rent ranges, plus a short footer noting that figures are indicative. Canvas text uses a system CJK-capable font stack and falls back to the operating system's available sans-serif fonts.
