# Atelier Lumière

The gallery uses HTML, CSS, and vanilla JavaScript in English, French, and Ukrainian. Opening `index.html` shows a static preview including the journal, an original silent illustrated time-lapse, the care guide, seasonal colours, and sample calculators. The preview cannot take payments or save requests. The same files are served alongside the PostgreSQL API when the server is running.

## Run the site

Use Node.js 20.9 or newer, npm and a PostgreSQL database with `pgcrypto` available.

```sh
cd server
npm ci
cp -n .env.example .env
```

Set `DATABASE_URL`, `PUBLIC_ORIGIN` and a unique `SESSION_SECRET` of at least 32 random bytes in `server/.env`. Keep this file private. Use `COOKIE_SECURE=true` with HTTPS. Set `PUBLIC_ORIGIN` to the site origin without a trailing slash. The example uses `http://localhost:8787`.

```sh
npm run migrate
npm start
```

`npm run migrate` applies outstanding numbered SQL files in order and records each successful migration. The server serves only the public HTML, JS, CSS, artwork and asset paths alongside `/api`. For separate hosting, publish just these public paths and set `apiBaseUrl` in `js/settings.js`. Configure same-site session cookies and the exact frontend origin.

For the first administrator, supply `ADMIN_EMAIL`, `ADMIN_PASSWORD` (12 or more characters) and optionally `ADMIN_NAME` to `npm run admin:create` through the environment. Remove these variables after use. The command also resets the password and role of an existing user with this address. Sign in at `admin.html`. Buyers use `account.html`.

## Publishing and sales

- Set the public contacts in `js/settings.js`. Replace sample images and prices, the sold archive, release cards, hero slides and demo captions before publishing. The gallery falls back to the local catalogue when there are no available API artworks. The checkout accepts published server inventory in CAD. The demo catalogue cannot be charged. The general newsletter remains a preview.
- Use **Artworks** in the admin panel to add separate catalogue entries with unique slugs for originals, prints, posters, postcards and limited editions. Use cents for the JSON price. The format selector sets the format at creation. A limited edition starts with the selected print run as its stock. Upload product photos using the existing `S3_*` settings. Stock for each variant is independent. A buyer can order up to 20 copies per print, poster or postcard line. Originals and numbered editions use one copy per line.
- A signed payment event issues a QR certificate for an original or numbered work. A certificate opens a printable verification page without the buyer’s details. The receipt link is private. An expired checkout releases inventory, pending numbers and voucher credit. A full refund revokes the certificate.
- In **Studio** publish journal entries, exhibitions, milestones and media. Use a direct HTTPS file URL for a video or narration. For audio, enter the exact artwork slug, including case. A recording replaces the clearly labelled device narration. The time-lapse and timeline are examples until you add your own. The calendar lists events by date. Include times, time zones and locations in the event text.
- An account is required for commissions, release alerts, bidding and photo reviews. Release button `data-release` values must match future artwork slugs. The server checks for releases and auction winners every 15 seconds. In **Studio** start an auction for an available single original. The winner signs in and uses the auction section to check out at the winning price. No automatic charge is made.
- Buyers submit reviews with a public name, photographs and explicit consent from a paid purchase. The gallery shows only approved reviews. Approve or hide submissions in **Studio**. Buyers may withdraw their reviews. The photos and private commission references are re-encoded to WebP and stored in PostgreSQL. Include this data in the backup and retention plan.
- In **Orders** enter a shipment number and the carrier’s HTTPS tracking link. The account and receipt show the link, and the email queue receives the update. Shipment status is managed by the studio.
- **Customers** sets individual discounts. **Studio** manages expiring promotional codes. The larger discount applies, with no stacking. Baskets containing auction lots are excluded. `SHIPPING_RATES` holds per-country CAD cents for the first item and each additional item. Unlisted permitted countries use `SHIPPING_FLAT_CENTS` (defaults to zero). Confirm all example rates before opening sales. The currency menu uses editable illustrative conversions from `displayRates` in `js/settings.js`. Checkout stays in CAD.

## Commission workflow

Open available dates in **Studio**. Each date accepts one active commission. Users choose a painting or pet portrait, size (10–200 cm per side), palette and brief. Upload up to five JPEG, PNG or WebP photos per request, each up to 5 MB and 30 megapixels. A pet portrait requires at least one photo. Only the owner and studio administrators can retrieve project files.

The estimate in CAD cents is `COMMISSION_BASE_CENTS + width × height × COMMISSION_AREA_CENTS`, plus `COMMISSION_PET_CENTS` for a portrait. The example values are 5000, 8 and 3500. The administrator sends a final quotation in CAD before the deposit is due. The default deposit is 30% (`COMMISSION_DEPOSIT_PERCENT`). A paid deposit unlocks sketch upload. The client can approve the current sketch or request a revision and leave notes in the private chat. The artist then updates painting, ready and completed stages. Open chats refresh every six seconds. Arrange the remaining balance with the studio.

## Payments and email

Start in Stripe test mode. Configure `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `PUBLIC_ORIGIN`, `TAX_AUTOMATIC` and optionally `STRIPE_TAX_CODE`. Register `/api/stripe/webhook` for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired`, `checkout.session.async_payment_failed` and `charge.refunded`. Only verified payment events complete purchases. The return page looks up the receipt. Enable [Klarna in Stripe](https://docs.stripe.com/payments/klarna/accept-a-payment?payment-ui=checkout) and set `STRIPE_KLARNA=true` to offer installments to eligible buyers.

Gift cards require payment and SMTP configuration. The studio sells 75, 150 and 300 CAD cards. Paid cards are sent by email with a random code. Recipients may check their balance and use the code for merchandise or a commission deposit. Credit applies after discounts, before Stripe tax calculation, and excludes shipping. A remaining balance stays on the card. Verify this pricing and tax configuration against studio policy before live use.

Configure `SMTP_HOST`, `SMTP_PORT`, `MAIL_FROM` and any required credentials. The SQL mail queue keeps pending message bodies, including undelivered codes, until accepted by SMTP. Restrict database access. Delivery failures retry after ten minutes. The stored gift card lookup uses a hash. Never use real customer addresses or production keys in local tests.

## Verification

Run `npm test` from `server/`. To include the integration test, set `ATELIER_TEST_DATABASE_URL` to a dedicated PostgreSQL test database whose user may create schemas. The test creates and drops an isolated schema, uses a fake checkout provider, submits locally signed webhook events, and intercepts email delivery.

## Gallery

Open a painting with its title or details link. Selecting the thumbnail opens a quick view. The full-screen viewer uses the current results and sort order when launched from the catalog. Use the arrows or swipe to navigate and Esc to leave. The home slideshow starts paused when the visitor prefers reduced motion.

## Studio photos

1. Put the studio photographs in `assets/studio/`. Replace `studio.jpg`, `easel.jpg` and `painting.jpg`, or change the paths in `studioPhotos` in `js/settings.js`.
2. Edit each caption in English, French and Ukrainian, in that order. The first photo is the lead image.
3. Set `studioDemo` to `false` when all sample photographs have been replaced. An empty photo list hides the section.

The sample photographs are from [Quiet Studio](https://unsplash.com/photos/an-artists-studio-filled-with-paintings-and-supplies-rI0X8REhZis), [Anastassia Anufrieva](https://unsplash.com/photos/a-wooden-easel-with-a-painting-on-top-of-it-nWsBD-MmC38) and [Vitaly Gariev](https://unsplash.com/photos/an-artist-is-painting-in-a-well-lit-studio-uXxczPE3tzk) on Unsplash.
