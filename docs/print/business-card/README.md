# 420Blazin business card

Print-ready files for a standard US business card, built 2026-11-28.

| file | what |
|---|---|
| `420blazin-business-card-print.pdf` | 2 pages (front, back), **3.75 × 2.25 in including 0.125 in bleed** on every side; trim is 3.5 × 2 in. Text sits 0.125 in inside the trim (0.25 in from the page edge). Backgrounds print to the edge. |
| `card-front-300dpi.png`, `card-back-300dpi.png` | 1125 × 675 px previews at 300 dpi, same size as the PDF pages. |
| `card.html` + `render.mjs` | the source; `node docs/print/business-card/render.mjs` re-renders everything. |
| `qr-strain-finder.png` | the QR module (25 × 25, error level M). Payload `https://420blazin.com/qr`, verified with zbarimg on the rendered PNG and PDF. |

Moo variant (ordered 2026-11-28, 100 cards, Original paper, matte): Moo's Standard artwork is 3.66 × 2.16 in
(0.08 in bleed, safe area 3.34 × 1.84), so `card-moo.html` + `render-moo.mjs` produce `420blazin-business-card-moo.pdf`
and the single-page `moo-front.pdf` / `moo-back.pdf` that Moo's uploader takes one side at a time. Same trim, same insets.

Printer notes (generic 0.125 in bleed PDF): upload the PDF as "with bleed, 0.125 in". Colours are RGB; the printer's CMYK
conversion is fine for these (deep green #0d3320, cream #fbf7ee, amber #ffb347, leaf green #63d471).
The QR is dark green on white at 1.1 in, scannable from a phone at arm's length. Ask for a matte or
uncoated finish so the QR does not glare.

Short links on the card (served by the seo-proxy worker, `workers/seo-proxy/src/shortlinks.ts`):
`420blazin.com/qr` → Strain Finder (tagged `utm_source=card`), `420blazin.com/book` → the book on
Amazon, `420blazin.com/card` → home. Never remove a path that has been printed.

The email on the front is `hello@420blazin.com`. Since 2026-11-28 it is live: Cloudflare Email
Routing on the 420blazin.com zone forwards it to Bill's ememetics inbox (route1-3.mx.cloudflare.net,
SPF include:_spf.mx.cloudflare.net). Outbound newsletter mail still goes out through Resend from
news@420blazin.com; the two do not interfere.
