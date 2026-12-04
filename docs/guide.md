# Shop Book server: a plain-language guide

Explanations for studying the server, written as each task is built. The exact contract is in `api.md`; this file explains the **why**.

---

## BE1 Part A: the foundations

### What happens to every request

Every request passes through the same steps, in this order (`src/app.js`):

1. **A request ID** (`requestId.js`). The server gives the request its own random ID (a UUID) and sends it back in the `X-Request-Id` header. Every log line for that request carries it. When something breaks, the trader's Help message includes the ID, so the developer can find the exact request in the logs **without seeing anyone's records**. An ID sent by the phone is ignored, so nobody can make their requests look like someone else's.
2. **A log line** (`requestLog.js`), written when the answer has been sent: time, ID, method, path, status, how long it took. Never the body, the cookies, the headers or the query string, because those can hold passwords, tokens, phone numbers and emails. As a safety net, the logger itself replaces keys such as `password`, `token`, `cookie`, `email` and `phone` with `[removed]` (`logger.js`).
3. **Security headers** (`securityHeaders.js`): small instructions to the browser that close known doors (don't guess file types, don't show the API inside another site's frame, don't pass addresses to other sites, use HTTPS only, don't cache business data).
4. **CORS** (`cors.js`): tells browsers which websites may **read** the API's answers: only the phone app's address.
5. **Reading the body**, at most 1 MB. The exact bytes are kept too (`req.rawBody`): from BE5, each phone signs its requests, and the signature covers these bytes exactly as sent.
6. **The CSRF check** (`csrf.js`), explained below.
7. **The route** itself (from the route registry, `src/routes/index.js`).
8. **Not found / the error handler** (`errorHandler.js`): anything that went wrong becomes the one error format.

### Why the environment is checked at start-up

The server reads its settings (database address, the app's address…) from environment variables. If one were missing, the server might start and then fail on the first sale, which is much worse than not starting. So `src/config/env.js` checks them all with Zod **before anything else** and stops with a list like:

```text
Invalid environment variables:
  - DB_HOST is missing
  - CLIENT_URL has an invalid value (Invalid URL)
See .env.example for what each one holds.
```

It names the variable but **never prints its value**, because the value could be a password. Production has extra rules: the database must use SSL (`DB_SSL_CA_PATH`), and the number of proxies (`TRUST_PROXY`) must be set on purpose.

### The error format

Every error the app receives looks the same: `{ "error": { "code", "message", "fields"? } }`. The **code** is what the app acts on (`RATE_LIMITED` means wait, `INTERNAL_ERROR` means keep the records and retry). The message is plain words for people.

An **unexpected** error (a bug, or the database going away) never shows its details: those could include SQL or a customer's phone number. The app gets "Something went wrong. Reference: …" with the request ID, and the details go to the server's log under the same ID. Even in the log, a database error's message and SQL are left out (they can contain the values being saved); only its type, code and where in the code it happened are kept.

### CSRF, in layers (and why CORS isn't enough)

**CSRF** (cross-site request forgery) is when another website makes your browser send a request to Shop Book, with your sign-in cookie attached, that you never meant to send ("record a repayment"). Three layers stop it:

1. From BE2 the session cookie is `SameSite=Lax`: browsers don't attach it to most requests started by other sites.
2. Every request that changes something (`POST`, `PUT`, `PATCH`, `DELETE`) must carry `X-Requested-With: XMLHttpRequest`. An ordinary form on another website can't add custom headers. A script on another website could only add it after asking the browser's permission through CORS, and our CORS rules refuse every site except the app.
3. If the browser says where the request came from (`Origin`), it must be the app's address. The account endpoints (sign-in, sign-up, password reset; from BE2) go further and **require** the `Origin`. Only in development may it be missing, so Postman works on your laptop.

**Why CORS isn't the protection:** CORS only controls whether another site can **read** the answer. It doesn't stop the request from being **sent**, and a request that's sent can already have changed something. That's why the header and Origin checks exist.

### Trust proxy: whose address is it?

In production a phone's request goes phone → Vercel (the app's rewrite of `/api`) → Render's router → our server. Each proxy adds the address it received the request from to the `X-Forwarded-For` header. Without being told, Express would see only the last proxy's address, and the rate limits would count **every phone as one**. `TRUST_PROXY` says how many proxies to trust, so `req.ip` is the phone's own address. It must not be **too high** either: then a phone could put a fake address in `X-Forwarded-For` and escape the limits. That's why the number is measured in BE1 Part B (with `LOG_PROXY_CHAIN=true` for one test) rather than guessed.

### Rate limits

`src/lib/rateLimiter.js` counts requests per key (an IP address, a login, a user) in fixed windows, for example "10 sign-ins per 15 minutes", and answers `429 RATE_LIMITED` with `Retry-After` when a key goes over. The counts live in the server's memory. That's fine while there's **one** server instance, but a restart resets them, and two instances wouldn't share them. Before running more than one, the counts move to a MySQL table. The limiter is ready now; the routes that use it arrive in BE2 (sign-in, sign-up, password reset) and BE5 (sync, devices).

### Health

`GET /api/health` answers only `{ status, database, version }`, with `ok` or `down`. It answers **200** when MySQL replies and **503** when it doesn't, so a monitoring tool sees the problem from the status code alone. It never says *why* the database is down (no hostnames or error messages), because anyone can call it. The phone app calls it when it opens, partly to wake the free Render server, which sleeps after 15 minutes.

### The route registry and `check:api-docs`

The phone app is built in a separate project that can only read `docs/api.md`. If an endpoint existed but wasn't in `api.md`, or `api.md` described one that didn't exist, the app would be built wrong. So every route is declared in one table (`src/routes/index.js`), and `npm run check:api-docs` (part of `npm test`) compares that table with the `### METHOD /path` headings in `api.md`, failing if either side is missing something.

### Shutting down cleanly

When Render restarts or stops the service, it sends a `SIGTERM` signal. The server then stops accepting new connections, lets requests in progress finish (a sale being saved, for example), closes the database connections and exits (`src/server.js`). If that takes more than 10 seconds, it exits anyway.

---

## BE1 Part B: ready for production

### The database's certificate (SSL)

On Aiven the database is on the internet, so the connection is encrypted (SSL). Encryption alone isn't enough: the server must also know it's talking to **the real** database and not something pretending to be it. Aiven gives a **CA certificate** (`ca.pem`) that proves this, and the connection refuses any database whose certificate doesn't match (`rejectUnauthorized: true`).

The certificate isn't a password, but it belongs to your setup, so it never goes into GitHub. The server accepts it in one of two ways (`src/config/database.js`):

- **`DB_SSL_CA_PATH`**: a path to the file. On your laptop it's kept outside the project folder; on Render it can be a *Secret File*, which Render puts in `/etc/secrets/`.
- **`DB_SSL_CA`**: the certificate's text itself in an environment variable, in case Secret Files aren't available. Some dashboards keep a value on one line, so `\n` in the text is turned back into real line breaks.

Setting both is refused, so it's never unclear which certificate is used. Text that doesn't look like a certificate is refused at start-up too.

### Why production migrations have their own guarded script

A migration changes the shape of the database (new tables, new columns). Run against the wrong database, it could change something it shouldn't. `npm run db:migrate:production` (`scripts/migrate-production.js`) makes that hard to do by accident:

- it reads **only** `.env.production`, and stops if the file isn't there;
- it **doesn't** pass on the terminal's own variables, so a `DB_HOST` left over from another project can't redirect it;
- the file must say `NODE_ENV=production` and pass the full environment check (certificate, `TRUST_PROXY`), so a copied development file is refused;
- it prints the host and database name before it starts, so you see where it's going;
- it allows only two commands: apply migrations, and show their status. Undoing migrations on production is deliberately not offered; a mistake there is fixed by a new migration (fix forward).

### Measuring the proxies twice

`TRUST_PROXY` must match the real number of proxies in front of the server (see "Trust proxy" above). Right now a phone reaches Render **directly**, so that path is measured first. Once the app is on Vercel (FE1), requests also pass through Vercel's rewrite, one more hop, so the measurement is repeated then. The `onrender.com` address stays reachable directly as well, so the re-check also makes sure a direct request with a forged `X-Forwarded-For` can't choose its own `req.ip`.

---

## BE2: accounts

### The tables, and what the database itself guarantees

BE2's migration (`migrations/20261103100000-create-accounts.js`) creates six tables: `User`, `Business`, `BusinessSettings`, `Location`, `Membership` and `EmailToken`. Some rules are enforced by **MySQL itself**, so even a bug in the code can't break them:

- **One phone number, one account; one email, one account** (unique keys on `User.phone` and `User.email`).
- **Phone numbers are always stored as `+233XXXXXXXXX`**, and emails in lower case (`CHECK` constraints), so "024 123 4567" and "+233241234567" can never become two accounts.
- **One active owner per business.** `Membership` has a column MySQL works out by itself, `activeOwnerBusinessId`: the business's ID when the row is an *active owner*, otherwise empty. A unique key on it means a second active owner is impossible. Empty values don't clash, so any number of managers and associates are fine.
- **The business name is 1–60 characters, the receipt note at most 120** (`CHECK` on `BusinessSettings`). The name lives only in the settings row (there's no `Business.name`), so it's typed once at sign-up and changed in one place.
- **Every business table has a `(businessId, id)` unique key** from the start. From BE3/BE4, tables that point at each other use *composite* foreign keys on that pair, so a row can never point at another business's record.

### `runTransaction`: all or nothing

Sign-up writes five rows (user, business, settings, shop, membership) plus the email token. If the server stopped halfway, a business with no owner would be left behind. A **transaction** makes the writes one unit: they're all saved together, or none of them is.

`runTransaction(fn)` in `src/db.js` is the **only** place in the code that opens a transaction (a test scans the code to make sure). Two requests can block each other in the database (a *deadlock*); MySQL then cancels one transaction, which is safe because nothing of it was saved. `runTransaction` simply runs it again (up to 3 times, after a short random wait). If it still can't, the answer is `503 TRY_AGAIN`: temporary, try again later. In BE5, `runOperation` (for sync) is built on top of it.

### Passwords

- **Never stored**, only their **argon2id hash** (`src/lib/passwords.js`). A hash is one-way: you can check a password against it, but you can't get the password back. argon2id is deliberately slow and memory-hungry, so someone who stole the database couldn't try billions of guesses.
- **Rules:** at least 8 characters, at most 128 (long passphrases welcome), and not on the list of the most common passwords (`src/lib/common-passwords.txt`, a plain file you can add to).
- **Sign-in never reveals who has an account.** A wrong password, an unknown phone number and an unknown email all get exactly the same answer. When the account doesn't exist, the server still checks the password against a dummy hash, so even the *time* taken is the same.
- **Rate limits** stop guessing: 10 sign-in attempts per 15 minutes per login and per connection.

### Sessions: the cookie, 30 days and 90 days

After signing in, the phone holds a **cookie** with a signed token (a JWT) saying `{ userId, sessionVersion, issuedAt }` (`src/lib/session.js`). It's signed with `JWT_SECRET`: without the secret nobody can make or change one.

- **HTTP-only:** the app's own JavaScript can't read the cookie. If a malicious script ever got into the app, it still couldn't copy the sign-in.
- **30 days idle:** each signed-in request renews the cookie for 30 more days, so people who use the app daily stay signed in, offline included.
- **90 days absolute:** `issuedAt` is the moment of signing in and never moves. After 90 days the person signs in again, however active. A lost phone can't stay signed in forever.
- **`sessionVersion`** is a counter on the user in the database, checked on every request. Changing a password, phone number or email adds 1, so every other phone's cookie (with the old number) stops working at once. The phone that made the change gets a new cookie with the new number.
- Removing someone from a business (BE3) does **not** change `sessionVersion`: they lose that business only, not their other ones.

### Email links: one-time tokens

Confirming an email and resetting a password work by email link (`src/lib/tokens.js`):

1. The server makes 32 random bytes (the **token**), puts it in the link, and stores only its **SHA-256 hash**. A copy of the database is useless for opening links: you'd need the token itself, which exists only in the email.
2. When the link is used, the server hashes the token again and looks for that hash, unused and not expired.
3. It marks it used with one conditional update ("…where it isn't used yet"). If two requests race with the same link, only one of them changes the row, so the link works **exactly once**, without locking anything.
4. Asking for a new link makes the older ones unusable. Confirm links last 24 hours, reset links 30 minutes.

### Forgot password, without giving anything away

`POST /api/auth/forgot-password` **answers first**, always with the same sentence, and only then (in the background, `src/lib/background.js`) looks up the account and sends the email. So neither the words nor the response time show whether the account exists. A reset link goes only to a **confirmed** email: an unconfirmed address might belong to someone else. Every error in that background work is caught and logged, so it can never crash the server. Setting a new password ends **every** sign-in, on every phone.

### Emails: sent after saving, never lost

The email adapter (`src/lib/email.js`) sends through Brevo's HTTPS API in production, prints the whole email (link included) in the terminal in development, and keeps it in memory in tests. In production the log gets only the template's name and the user's ID, never the address or link.

Emails are sent **after** the database change is saved. If sending fails, nothing is undone. Sign-up and change-email still succeed and say `emailSent: false`, and the person taps **Send the link again** (that endpoint answers `502 EMAIL_NOT_SENT` when it fails, because sending is its whole job).

### Changing your email safely

A new email is kept as **pending** until its link is tapped; the old one keeps working until then. A notice goes to the old address, with the new one partly hidden (`ne***@example.com`), so someone whose account was taken over finds out. If another account takes the address before the link is tapped, confirming is refused and nothing changes.

### Terms

The privacy notice and terms are Markdown files in `legal/` (English and Twi; the Twi files are placeholders until translated). Sign-up records the version accepted and when. If the version ever goes up, people who accepted an older one get `403 TERMS_REQUIRED` on most endpoints until they accept the new one; `me`, sign-out, accept-terms, change-password and the language setting still work, so the app can get them there.

---

## BE3: the team

### Which business? `X-Business` and `requireAuth`

One person can belong to several businesses: their own shop, its practice shop, and maybe another shop they work in. So every business request says which business it's for with the `X-Business` header, and the header is **required**. A missing one is answered `400 BUSINESS_REQUIRED`, so a bug in the app can never quietly land a record in the wrong shop.

`requireAuth` (`src/middleware/requireAuth.js`) then looks up the person's membership **in the database, on every request**:

- no membership in that business (or just an invitation not yet accepted) → **404**, exactly like a business that doesn't exist, so nobody can find out which businesses exist;
- a membership the owner ended → **403 `ACCESS_REMOVED`**, and the phone wipes that business's data;
- the business is closing → **403 `BUSINESS_CLOSING`**;
- a temporary password not yet replaced → **403 `PASSWORD_CHANGE_REQUIRED`**; terms not accepted → **403 `TERMS_REQUIRED`**.

Then `requireRole('owner')` checks the role it just read. The phone's own idea of its role is never trusted: if the owner changes someone's role, it counts on their very next request.

### Removing someone without signing them out everywhere

Removing a member ends their membership in **this** business only (`removedAt` is set). Their `sessionVersion` doesn't change, so they stay signed in and keep working in their other businesses (ADR-19). Their next request to this business is refused, because `requireAuth` re-reads the membership every time. Nothing they recorded is changed. From BE5, their phones for this business are revoked in the same step.

### Temporary passwords

When the owner adds someone new, the server makes a **temporary password** like `k7m4p-q2xnr`: 10 random characters, lower case, without look-alikes (no 0/o, 1/l/i), so it's easy to read out and type on a phone. It appears **once**, in that one answer, which is never cached. The database keeps only its argon2id hash, and it never appears in the logs or in the ChangeLog. The person must choose their own password at their first sign-in (`mustChangePassword`), then accept the terms.

### Invitations: why an existing account isn't "added"

If the phone number already has a Shop Book account (someone who also works in another shop), the owner **can't** be allowed to set its password, or one owner could take over a person's access to another business. So instead:

- the server creates an **invitation** (a membership waiting to be accepted); the account itself isn't touched;
- the owner sees only the **name and number they typed** and "Waiting for them to accept", never the account's real name or email;
- the answer has the same fields as for a new person, only without a temporary password;
- the person sees the invitation in `GET /api/auth/me` at their next sign-in and accepts or declines it. Only they can answer it.

### Resetting a staff member's password, safely

A staff member with no confirmed email who forgets their password asks the owner, who gets a new temporary password for them (all their sign-ins end). If that person **also belongs to another business**, the reset is refused (`RESET_NOT_ALLOWED`): a password works everywhere, so one owner must never be able to set it. They use **Forgot password** by email instead, or ask for help.

### The ChangeLog

Every team change (adding or inviting, accepting, declining, a role change, a password reset, a removal) adds a row to `ChangeLog` **in the same transaction** as the change: who, when, and what it was before and after. Because it's the same transaction, the history can never miss a change or show one that didn't happen. Rows are only ever added. From BE5 the same table records every edit of products, customers and settings.

### The database's state rule for memberships

A membership can only be in one of three states, enforced by a `CHECK` in MySQL: **active**; **invited** (not active, not ended, with an invitation time); **ended** (removed, or declined). An owner can never be an invitation, and the one-active-owner key from BE2 still applies.

---

## BE4: keeping businesses apart

Every shop's records are private: no other business, not even the neighbour, may see or change them. That's protected in **three layers**, so one mistake is never enough to break it.

### Layer 1: `requireAuth` chooses the business from the database

As in BE3: the business comes from the person's own memberships, read from the database on every request, never from what the phone claims.

### Layer 2: `scoped()`, the only way handlers touch business tables

`src/services/scoped.js` gives each business table five methods: `findOne`, `findAll`, `count`, `create` and `update`. Every one of them adds `businessId = <the request's business>` by itself:

```js
const s = scoped(req, models);
await s.Membership.findOne({ where: { id: membershipId } });
// really runs: WHERE id = … AND businessId = <this business>
```

- A query that tries to set its own `businessId` is refused (a bug, answered as a 500).
- `create` sets `businessId` itself; `update` needs a `where` and can never change `businessId`.
- There's **no `destroy`**: business records are only ever deleted by `deleteBusinessData`.
- `update` refuses **permanent records** (sales, repayments… as they arrive), which are never changed.

**Another business's ID is answered exactly like an ID that doesn't exist** (404, same words): a scoped search simply finds nothing. So nobody can even learn that a record exists in someone else's shop.

A test reads the code and fails if any file in `src/routes/` touches a business table directly or runs SQL itself. The few places that genuinely work across businesses (creating a business at sign-up, a person's own memberships and invitations, the "do they belong elsewhere?" check before a reset) live in `src/services/`, each with a comment saying why.

### Layer 3: the database refuses cross-business links (composite foreign keys)

Every business table has a unique key on `(businessId, id)`. When one business table points at another, it does so with **both** columns:

```sql
-- in the migration of a table that points at a product (e.g. SaleItem, BE8):
CONSTRAINT fk_saleitem_product FOREIGN KEY (businessId, productId)
  REFERENCES Product (businessId, id)
```

Now a sale line of business A pointing at a product of business B is impossible: the pair `(A, B's product)` doesn't exist in `Product`, so MySQL refuses the row, even if the code had a bug. **Every later migration follows this pattern** for references between business tables.

The first two (BE4):

- `ChangeLog (businessId, changedBy)` → `Membership (businessId, userId)`: a change in A can only be recorded as made by someone with a membership in A.
- `BusinessSettings (businessId, updatedBy)` → `Membership (businessId, userId)`: settings can only be marked as edited by a member of that business.

**NULL means "a system change".** `changedBy` and `updatedBy` may be empty when no person made the change (later scheduled jobs, BE13 and BE15). MySQL skips a foreign key check when one of its columns is NULL, so such rows are accepted; a test checks it.

### Proving it: `npm run test:isolation`

`tests/isolation/isolation.test.js` builds two businesses, A and B, each with an owner, a staff member, an invitation and a removed member, then:

- tries **every business endpoint** with B's IDs while working in A, and checks the answer is identical to a made-up ID (404) and that B's records didn't change;
- sends `X-Business: B` from A's people (404 everywhere);
- tries to answer B's invitations from A (404);
- inserts rows **straight in MySQL** that would link A to B's people, and checks the database refuses them.

It also **refuses to pass** if a route is marked `business: true` without a case, and another test refuses any route Express has that isn't marked `business: true` or `false`. So every later task must add its own isolation cases, or the build fails.

### Deleting: only two places

Only `deleteBusinessData` (BE15/BE16) deletes business records. The one other kind of delete is **housekeeping** of short-lived technical rows (expired nonces from BE5), and only those listed in `src/services/housekeeping.js`. That list is empty now, and a test pins it, so adding anything needs the owner's OK.

---

## BE4.5: international-ready, Ghana first

Shop Book is built so a business in another country could use it (Decision F-27), but **only Ghana is offered** until another country's legal texts, payment methods and translations are ready. So the code never assumes Ghana; it reads it from the business or from the reference tables.

### The reference tables (`src/locale/`)

Plain data, changed only by a code change with tests:

- **Countries** (launch: GH): dialling code `233`, trunk prefix `0`, 9-digit national numbers with the mobile prefixes, currency GHS, time zone `Africa/Accra`, payment methods cash and mobile money (shown "MoMo"), default language English.
- **Currencies** (launch: GHS): `minorUnits` 2 (pesewas), the symbol `GH₵`, and exactly how to write an amount.
- **Languages** (launch: `en` complete, `tw` draft): anything not translated falls back to English.
- **Payment methods:** `cash`, `mobile_money`.

The phone gets them from `GET /api/reference`.

### Money in minor units, written the same everywhere

Money is always a **whole number of the currency's smallest unit** (pesewas for GHS), in fields ending in `Minor`. Never decimals: `0.1 + 0.2` isn't exactly `0.3` in floating point, and a shop's money must never drift. How many decimals to show comes from the currency table.

`src/locale/money.js` writes an amount using only integer arithmetic: `120050` → "GH₵ 1,200.50", with a **non-breaking space** after the symbol so it never wraps onto two lines. The phone app writes amounts with the same rules (not the browser's `Intl.NumberFormat`, which can differ from one phone to another), so a receipt says exactly the same thing on every phone and on the server.

### Phone numbers in E.164

Every phone number is stored as **E.164**: `+`, the country code, then the number (`+233241234567`). A number typed in local form (`024 123 4567`) is read using a country: the business's country, or the one chosen on the sign-in screen (Ghana by default). The database refuses anything that isn't E.164. One form means one account per number, and WhatsApp links work.

### Each business's country, currency and time zone

A business gets its country at sign-up (Ghana by default), and with it its currency, time zone and payment methods. **Business days use the business's own time zone**, so "today" means the shop's today.

These three are **locked once money has been recorded** (`Business.moneyRecordedAt`, set by the first sale, repayment, debt brought forward, write-off or expense from BE8 on). Changing the currency afterwards would make every stored amount mean something else, and changing the time zone would move past sales to different days. Before that, the owner can change them (`PATCH /api/business/locale`); after it, the answer is `409 CURRENCY_LOCKED`.

### Payment methods per business

Each business lists the methods it uses (`paymentMethods`: cash and mobile money in Ghana). From BE8 a payment in any other method is refused (`PAYMENT_METHOD_NOT_ENABLED`). The sale rules don't change: what was paid is the sum of the payments, whatever their method. Day closes (BE12) check **each method separately**: the drawer for cash, the MoMo balance for mobile money.

### The migration

`migrations/20261107100000-international.js` turned the existing data international without changing its meaning: every existing business became Ghana, GHS and Africa/Accra with cash and mobile money; languages became open tags (values kept); the phone rule became E.164 (existing `+233…` numbers already fit); `defaultCreditLimitPesewas` became `defaultCreditLimitMinor`.

---

# The phone app

Explanations for studying the app (the frontend project), written as each FE task is built.

---

## FE1: setup and app shell

### What the pieces are

- **Vite** builds the app: it turns the React files in `src/` into a few small files in `dist/` that phones download. `npm run dev` runs it on your computer with instant reloads.
- **React** draws the screens; **React Router** decides which screen an address shows (`/sell`, `/customers`, `/stock`, `/today`, `/more`).
- **Tailwind** styles them with short class names (`bg-primary`, `text-title`). The colours and sizes from `docs/design.md` are defined **once** in `src/index.css` as CSS variables, so no component contains a colour code, and a design change is made in one place.
- **Dexie** is a friendly layer over the phone's built-in database (IndexedDB). FE1 only declares the tables; later tasks fill them.

### Why the app works with no network

The app is a **PWA** (installable web app). `vite-plugin-pwa` writes a **service worker**: a small script the browser keeps that saves the app's own files the first time it opens. After that the app opens from those saved files, even in airplane mode. It **never** saves answers from `/api`: those must always come fresh from the server.

When a new version is published, the service worker downloads it quietly and the app says **"A new version is ready"** with **Update now** and **Later**. It never reloads by itself, and refuses while something is being entered (`src/lib/unsavedInput.js`), so an update can't wipe out a sale halfway through.

### One door to the server

Every request goes through `src/api/client.js`. It always calls `/api/...` on the app's **own** address, never the server's. Locally, Vite's proxy passes `/api` on to your backend; in production, `vercel.json` passes it to Render. Because the browser thinks it's talking to one site, the session cookie works simply, and the security policy can say "talk only to yourself" (`connect-src 'self'`).

The helper never throws for a network or server problem; it returns a result, and `src/api/errors.js` decides what that means, straight from the table in `api.md`. The most important rule there: **no answer, a timeout, or a 5xx is always temporary.** Treating one of those as "rejected" could lose a trader's record; retrying never can.

### The sleeping server

The free server sleeps when unused and can take up to a minute to wake. So when the app opens, it calls `/api/health` in the background (`src/api/health.js`): that wakes the server, and the header shows **"Connecting…"** meanwhile. Requests wait up to 60 seconds. Nothing on the phone waits for it.

### Money without floating point

Computers store numbers like 0.29 inexactly: `0.29 * 100` gives `28.999999999999996`. For money that's unacceptable, so the app never does that. Amounts are whole **minor units** (pesewas for the cedi), and `src/lib/money.js` reads typed amounts **by their digits**: "120.5" becomes the digits "120" and "50", joined into 12050. Formatting goes the other way, also with digits. The tests (`money.test.js`) include the classic traps (0.29, 1.15, 4.35). Quantities work the same way: yards are stored as **half-yard units** (5 = "2.5 yards").

Amounts are shown with a **non-breaking space** after the symbol, so "GH₵ 1,000.00" can never be split over two lines.

### Languages: one list of words per language

All the app's words are in `src/i18n/en.js` and `src/i18n/tw.js`, under the same keys. Screens ask for `t('nav.sell')`, never type words themselves. The chosen language is saved in the phone's `shopbook-app` database, so switching it changes every screen at once and survives closing the app. `npm run check:i18n` checks the dictionaries against each other, including that `{placeholders}` match (a Twi line missing `{n}` would drop a number from the screen).

The app's own name (**Ledga**) is in exactly one place, `app.name`; the install name and the page title read it at build time.

### Security headers (`vercel.json`)

- **Content-Security-Policy:** the browser may run scripts only from the app itself, and talk only to the app's own address. If someone ever slipped code into a page, it couldn't run or send data elsewhere. From FE3 this protects the phone's signing key.
- **Referrer-Policy: no-referrer:** password-reset links carry a token in the address; this stops the address being sent to any other site.
- **X-Frame-Options / frame-ancestors:** no other site can show the app inside a frame (to trick someone into tapping).
- **HSTS:** phones always use HTTPS for the app.

### The icons

The logo SVGs in `public/icons/` are turned into the PNG sizes Android needs by `npm run icons`, which uses Chrome on your computer. The **maskable** icon is a full green square with the drawing in the middle 70%, so Android's round mask never cuts it.

### Twi to check

Every Twi line in `src/i18n/tw.js` is a **draft written by Claude Code** and needs a Twi speaker's review before real traders use it (FE12). For FE1 that is **every key** in the file:

| Key | English | Draft Twi |
|---|---|---|
| `nav.main` | Main menu | Nhyehyɛe titiriw |
| `nav.sell` / `sell.title` | Sell | Tɔn |
| `nav.customers` / `customers.title` | Customers | Adetɔfoɔ |
| `nav.stock` / `stock.title` | Stock | Nneɛma |
| `nav.today` / `today.title` | Today | Ɛnnɛ |
| `nav.more` / `more.title` | More | Nkaeɛ |
| `common.back` | Back | San kɔ akyi |
| `sell.empty` | No products to sell yet. | Nneɛma biara nni hɔ a wobɛtɔn seesei. |
| `customers.empty` | No customers yet. | Adetɔfoɔ biara nni hɔ seesei. |
| `stock.empty` | No products in stock yet. | Nneɛma biara nni sotɔɔ no mu seesei. |
| `today.empty` | No sales today yet. | Wonntɔnee hwee ɛnnɛ seesei. |
| `language.title` | Language | Kasa |
| `language.en` | English | Borɔfo |
| `about.title` | App and server | App ne server |
| `about.appVersion` | App version | App no version |
| `about.serverVersion` | Server version | Server no version |
| `about.checkAgain` | Check again | Hwɛ bio |
| `server.connecting` / `sync.connecting` | Connecting… | Ɛrekɔ so ahyɛ ase… |
| `server.ok` | Working | Ɛreyɛ adwuma |
| `server.down` | Not working right now. Your records are safe on this phone. | Ɛnyɛ adwuma seesei. Wo nkrataa wɔ fon yi so dwoodwoo. |
| `server.unreachable` | Can't reach it right now. Your records are safe on this phone. | Yɛntumi nnu hɔ seesei. Wo nkrataa wɔ fon yi so dwoodwoo. |
| `server.offline` | No internet. Your records are safe on this phone. | Intanɛt nni hɔ. Wo nkrataa wɔ fon yi so dwoodwoo. |
| `sync.sending` | Sending… | Ɛremena… |
| `sync.notSentYet` | Not sent yet | Wɔmmɛmanee |
| `sync.notSentCount` | {n} not sent | {n} wɔmmɛmanee |
| `sync.allSent` | All sent | Wɔde ne nyinaa akɔ |
| `sync.needsAttention` | Needs attention | Ɛhia sɛ wohwɛ |
| `update.ready` | A new version is ready. | Version foforɔ wɔ hɔ. |
| `update.now` | Update now | Fa foforɔ no seesei |
| `update.later` | Later | Akyiri yi |
| `update.finishFirst` | Finish what you are entering first. The update will wait. | Wie deɛ wo kyerɛw no kane. Foforɔ no bɛtwɛn. |
| `update.offlineReady` | Ready to work without internet. | Ɛbɛtumi ayɛ adwuma a intanɛt nni hɔ. |

The words most likely to need a better choice: "Stock" (Nneɛma just means "things"), "More", "Connecting…", "Not sent yet", and whether traders would rather see English words like "server" and "version".

**Length matters too.** On a 360px phone with large text, tab labels have about 70px each: "Adetɔfoɔ" and "Nneɛma" then break mid-word onto a second line, and "Ɛrekɔ so ahyɛ ase…" wraps to four lines in the header. Nothing overlaps, but shorter words (one short word per tab, two or three for "Connecting…") will read better.

---

## BE5 Part A: phones and signed requests

### Why a phone needs its own key

A sign-in cookie proves "someone signed in as Ama". If it were ever copied off a phone, whoever has it could act as Ama from anywhere. So each phone also gets its **own key pair**, made on the phone by the browser (Web Crypto). The **private key can't be read out**, not even by the app's own code; it can only be asked to sign. The server keeps the **public key**, which can only check signatures.

Every business request is then **signed** (`src/lib/deviceSigning.js`). A copied cookie on another machine is useless: it has no key to sign with. A device ID on its own proves nothing either; only a valid signature does.

**Honest limit:** if malicious script ever ran *inside* the app, it could ask the browser to sign. The app's strict Content-Security-Policy (no outside scripts) is what prevents that.

### Registering a phone (enrolment)

This is the one moment a stolen cookie could be turned into a "trusted" phone, so it needs more than a sign-in:

1. **A challenge:** `POST /api/devices/challenge` gives 32 random bytes, valid 5 minutes, usable once (only their hash is stored, in `DeviceChallenge`).
2. **Proof of the key:** the phone signs the challenge with its new private key.
3. **The password:** `POST /api/devices` sends the public key, the signed challenge and the person's **current password**. The server checks all of it, then gives the phone its **device code** (3 characters such as `K7M`, from 29 letters and digits that can't be confused). Codes are never reused, not even after a phone is revoked, so receipt numbers like `K7M-0042` can never repeat.
4. The owner gets an email: "A new phone was added".

A device ID that already exists is refused (`DEVICE_ID_TAKEN`): a phone never swaps its key. A new key means a new device.

### What the server checks on every signed request (`requireDevice`)

The order is session → business (`requireAuth`) → **device** → role → handler:

1. **The device** must be this person's, in this business, and active. Anything else gets the same answer, `DEVICE_NOT_REGISTERED`, so nobody can probe someone else's phones.
2. **Not locked:** after 20 failed signatures in 15 minutes the phone is blocked for 15 minutes, and the owner sees it. Failures count **only** once the device is confirmed to be the person's own, so one member can't lock out another member's phone.
3. **The time** (`X-Signed-At`) must be within 5 minutes of the server's clock. Phones with a wrong clock still work: every answer carries `X-Server-Time`, and the phone signs with its clock **corrected** by the difference.
4. **The signature** covers the method, the exact path and query, the SHA-256 of the exact body bytes, the device, the business, the time and a nonce. Changing any of them after signing breaks it.
5. **The nonce** (16 random bytes) is saved in `DeviceRequestNonce` in its own short transaction, **before** the request's work. A unique key means two copies of the same request can't both pass, even at the same instant (`NONCE_REUSED`). Expired nonces of that phone are deleted on the same request: the one allowed "housekeeping" delete.

### Revoking a phone

The owner can revoke a lost or stolen phone (`DELETE /api/devices/:deviceId`). Its next request gets `DEVICE_REVOKED`, and the app wipes that business's data. Removing a member from the team revokes all their phones for that business in the same transaction.

### Trying signed endpoints yourself: `npm run dev:sign`

Postman can't sign with a key by itself, so `scripts/dev-sign.js` does it with a **throwaway test key** (kept in `.dev-device-key.json`, Git-ignored; the script refuses to run with `NODE_ENV=production`):

1. `npm run dev:sign -- new-key`
2. In Postman: `POST /api/devices/challenge` (signed in, `X-Business`), then `npm run dev:sign -- register-body --challenge <challenge>`. Paste the JSON into `POST /api/devices`, typing your password where it says so.
3. For each signed request: `npm run dev:sign -- headers --method GET --path /api/team --business <id>`, and copy the four headers into Postman. Each set works once and for 5 minutes.

---

## FE2: sign up, sign in, PIN

### Who is signed in, even offline

When someone signs in, the server's answer (`me`: the person, their businesses and roles, whether they accepted the terms) is saved in the phone's `shopbook-app` database (`src/auth/session.js`). That copy is what lets the app open **with no internet**, needing only the PIN. When the phone is online, the app asks the server again (`GET /api/auth/me`) on opening and on reconnecting, and replaces the copy.

The session itself is an HTTP-only cookie the app can't read. If the server says the session has ended (`401 NOT_SIGNED_IN`: 30 days unused, 90 days old, or the password changed elsewhere), the app **keeps everything** and only shows "Sign in again" above the tabs. Selling carries on.

### What happens after signing in, in order

`src/auth/nextStep.js` decides, from `me` and the phone's PIN record, which screen comes next: replace a temporary password → accept the current terms → answer invitations → "not part of any business" (if there's none) → **set a PIN** (required on each phone) → the PIN lock → the app. It's a small pure function with its own tests, so the order can't drift.

### The PIN

- A 4-digit PIN, set per person on each phone, **never sent anywhere**. Only a PBKDF2-SHA-256 hash is kept (random salt, 150,000 iterations; `src/crypto/pin.js`).
- A PIN has only 10,000 possibilities, so the hash alone wouldn't stop someone who copied the phone's storage. What protects it is the **5-tries rule**: each wrong PIN is counted on the phone *before* the screen reacts (closing the app can't reset it), and the fifth locks the app until the person signs in with their **password, online**. Then they choose a new PIN. Nothing on the phone is deleted.
- The lock comes back when the app opens and after **5 minutes in the background**.

### A different person on the same phone

If someone else signs in on a phone, the previous person's downloaded records (for an owner, cost prices and profit) must not be left for them to see. The rule (decided 6 Nov 2026): a different person may sign in **only when the previous person has nothing unsent**, with no way around it ("Ama has 3 records not sent. Connect to the internet to send them first."). Then the previous person's business data is removed; that removal arrives in FE3 with the sync engine.

### Email links and their tokens

Reset and confirm links carry a one-time token in the address. `src/lib/addressToken.js` takes it out **before the app even starts drawing** (`history.replaceState`), keeps it only in memory, and forgets it once used. So it never stays in the address bar, the history, or a screenshot.

### The privacy notice and terms, safely

The server sends them as Markdown. Instead of turning that into HTML (which could carry code), `src/lib/markdown.js` turns it into a plain tree of headings, paragraphs, lists, bold and italic, and React draws that tree as ordinary text. **Links are never clickable**: an `https:` address is shown after its words, and anything else (`javascript:`, `data:`…) is dropped. Tests prove no link can come out.

### Errors in words

`src/auth/formErrors.js` turns any failed request into words under the right field, or above the button, using only the error **code** from `api.md` (never the server's wording, which is English and may change). No internet, a timeout and a server error all say "try again"; a wrong login always says the same "Wrong phone number, email or password."

### Twi to check (FE2)

These lines were added in FE2. Like FE1's, they are drafts by Claude Code for a Twi speaker to check.

| Key | English | Draft Twi |
|---|---|---|
| `common.cancel` | Cancel | Gyae |
| `common.close` | Close | To mu |
| `common.save` | Save | Kora so |
| `common.wait` | Please wait… | Mesrɛ wo twɛn… |
| `field.show` | Show | Kyerɛ |
| `field.hide` | Hide | Fa sie |
| `role.owner` | owner | wura |
| `role.manager` | manager | ɔhwɛfoɔ |
| `role.associate` | sales associate | adetɔnfoɔ |
| `welcome.lead` | Your shop's sales, stock and debts, safe on your phone, even without internet. | Wo sotɔɔ no adetɔn, nneɛma ne ɛka, wɔ wo fon so dwoodwoo, mpo a intanɛt nni hɔ. |
| `welcome.signIn` | Sign in | Hyɛn mu |
| `welcome.createAccount` | Create a business account | Bue adwumayɛ akawnt |
| `signIn.title` | Sign in | Hyɛn mu |
| `signIn.againTitle` | Sign in again | Hyɛn mu bio |
| `signIn.login` | Phone number or email | Fon nɔma anaa email |
| `signIn.password` | Password | Ahintasɛm |
| `signIn.button` | Sign in | Hyɛn mu |
| `signIn.forgot` | Forgot password? | Wo werɛ afi wo ahintasɛm? |
| `signIn.reason.sessionEnded` | Your sign-in has ended. Sign in again to send your records. Everything on this phone is kept. | Wo hyɛn-mu no aba awieeɛ. Hyɛn mu bio na wo nkrataa nkɔ. Biribiara a ɛwɔ fon yi so wɔ hɔ. |
| `signIn.reason.forgotPin` | Sign in with your password, then choose a new PIN. | Fa wo ahintasɛm hyɛn mu, na afei paw PIN foforɔ. |
| `signIn.reason.lockedOut` | Sign in with your password, then choose a new PIN. | Fa wo ahintasɛm hyɛn mu, na afei paw PIN foforɔ. |
| `signUp.title` | Create account | Bue akawnt |
| `signUp.you` | You | Wo |
| `signUp.name` | Your name | Wo din |
| `signUp.phone` | Phone number | Fon nɔma |
| `signUp.phoneHint` | For example 024 123 4567 | Sɛ nhwɛsoɔ 024 123 4567 |
| `signUp.email` | Email | Email |
| `signUp.business` | Your business | Wo adwuma |
| `signUp.businessName` | Business name | Adwuma no din |
| `signUp.country` | Country | Ɔman |
| `signUp.passwordSection` | Password | Ahintasɛm |
| `signUp.password` | Choose a password | Paw ahintasɛm |
| `signUp.passwordHint` | At least 8 characters | Nkyerɛwdeɛ 8 anaa nea ɛboro saa |
| `signUp.termsSection` | Privacy and terms | Kokoam ne nhyehyɛeɛ |
| `signUp.readPrivacy` | Read the privacy notice | Kenkan kokoam nkra no |
| `signUp.readTerms` | Read the terms | Kenkan nhyehyɛeɛ no |
| `signUp.accept` | I accept the privacy notice and terms | Megye kokoam nkra ne nhyehyɛeɛ no tom |
| `signUp.button` | Create account | Bue akawnt |
| `legal.privacy` | Privacy notice | Kokoam nkra |
| `legal.terms` | Terms of use | Nhyehyɛeɛ |
| `forgot.title` | Forgot password | Wo werɛ afi ahintasɛm |
| `forgot.lead` | Type your phone number or email. If your email is confirmed, we will send you a link to choose a new password. | Kyerɛw wo fon nɔma anaa email. Sɛ wo email no ayɛ pi a, yɛbɛsoma link ama wo ma woapaw ahintasɛm foforɔ. |
| `forgot.button` | Send the link | Soma link no |
| `forgot.sent` | If that account has a confirmed email, we've sent a link. Check your inbox and spam. | Sɛ saa akawnt no wɔ email a ayɛ pi a, yɛasoma link. Hwɛ wo inbox ne spam. |
| `forgot.noEmail` | No email? Ask your shop owner to reset your password. | Wonni email? Ka kyerɛ wo sotɔɔ wura ma ɔnsesa wo ahintasɛm. |
| `forgot.backToSignIn` | Back to sign in | San kɔ hyɛn-mu |
| `reset.title` | New password | Ahintasɛm foforɔ |
| `reset.newPassword` | New password | Ahintasɛm foforɔ |
| `reset.again` | New password again | Ahintasɛm foforɔ no bio |
| `reset.button` | Save new password | Kora ahintasɛm foforɔ no |
| `reset.done` | Password changed. Sign in again. | Wɔasesa ahintasɛm no. Hyɛn mu bio. |
| `reset.signIn` | Sign in | Hyɛn mu |
| `reset.newLink` | Ask for a new link | Bisa link foforɔ |
| `confirm.title` | Confirm email | Si email so dua |
| `confirm.done` | Email confirmed. | Email no ayɛ pi. |
| `confirm.tryAgain` | Try again | San bɔ mmɔden |
| `confirm.continue` | Continue | Toa so |
| `ownPassword.title` | Choose your own password | Paw wo ankasa ahintasɛm |
| `ownPassword.lead` | Your shop owner gave you a temporary password. Choose your own now. | Wo sotɔɔ wura de ahintasɛm a ɛnnim kyɛ maa wo. Paw wo deɛ seesei. |
| `ownPassword.temporary` | Temporary password | Ahintasɛm a ɛnnim kyɛ |
| `ownPassword.button` | Save my password | Kora me ahintasɛm |
| `terms.title` | Privacy and terms | Kokoam ne nhyehyɛeɛ |
| `terms.lead` | Please read the privacy notice and the terms, then accept them to continue. | Mesrɛ wo kenkan kokoam nkra ne nhyehyɛeɛ no, na gye tom na toa so. |
| `terms.button` | Continue | Toa so |
| `invitations.title` | Invitations | Nsato |
| `invitations.text` | {business} invited you to join as {role}. | {business} to wo frɛ sɛ bɛyɛ {role}. |
| `invitations.accept` | Accept | Gye tom |
| `invitations.decline` | Decline | Mpene |
| `invitations.later` | Decide later | Akyiri yi |
| `noBusiness.text` | You're not part of any business any more. Ask a shop owner to add you. | Wonka adwuma biara ho bio. Ka kyerɛ sotɔɔ wura bi ma ɔmfa wo nka ho. |
| `session.ended` | Your sign-in has ended. Sign in again to send your records. | Wo hyɛn-mu no aba awieeɛ. Hyɛn mu bio na wo nkrataa nkɔ. |
| `session.signInAgain` | Sign in again | Hyɛn mu bio |
| `pin.setTitle` | Set your PIN | Hyɛ wo PIN |
| `pin.choose` | Choose a 4-digit PIN | Paw PIN a ɛyɛ nɔma 4 |
| `pin.again` | Type the same PIN again | Kyerɛw PIN no ara bio |
| `pin.mismatch` | The PINs didn't match. Choose your PIN again. | PIN abien no nyɛ pɛ. Paw wo PIN bio. |
| `pin.why` | The PIN opens the app on this phone, even without internet. | PIN no bue app no wɔ fon yi so, mpo a intanɛt nni hɔ. |
| `pin.lockTitle` | Enter your PIN | Kyerɛw wo PIN |
| `pin.enter` | Enter your 4-digit PIN | Kyerɛw wo PIN a ɛyɛ nɔma 4 |
| `pin.lockedOut` | Too many wrong PINs. Sign in with your password to open the app (this needs internet). Nothing on this phone is lost. | PIN a ɛnyɛ no adɔɔso. Fa wo ahintasɛm hyɛn mu na bue app no (ɛhia intanɛt). Biribiara nyera wɔ fon yi so. |
| `pin.forgot` | Forgot PIN? Sign in with your password | Wo werɛ afi PIN? Fa ahintasɛm hyɛn mu |
| `pin.signInWithPassword` | Sign in with your password | Fa wo ahintasɛm hyɛn mu |
| `pin.delete` | Delete | Pepa |
| `pin.entered` | {n} of 4 digits entered | Nɔma {n} wɔ 4 mu |
| `account.title` | My account | Me akawnt |
| `account.noEmail` | No email | Email nni hɔ |
| `account.notConfirmed` | Email not confirmed. | Email no nnya nyɛɛ pi. |
| `account.pendingEmail` | Waiting for you to confirm {email}. | Ɛretwɛn wo ma wosi {email} so dua. |
| `account.sendLink` | Send the link again | Soma link no bio |
| `account.linkSent` | We've sent a new link. Check your inbox and spam. | Yɛasoma link foforɔ. Hwɛ wo inbox ne spam. |
| `account.changePassword` | Change password | Sesa ahintasɛm |
| `account.changePhone` | Change phone number | Sesa fon nɔma |
| `account.changeEmail` | Change email | Sesa email |
| `account.addEmail` | Add email | Fa email ka ho |
| `account.currentPassword` | Current password | Ahintasɛm a wode di dwuma seesei |
| `account.newPhone` | New phone number | Fon nɔma foforɔ |
| `account.newEmail` | New email | Email foforɔ |
| `account.emailNote` | We will send a link to the new email. Your old email keeps working until you tap it. | Yɛbɛsoma link akɔ email foforɔ no so. Wo email dada no bɛyɛ adwuma kɔsi sɛ wobɛmia so. |
| `account.otherPhones` | This signs you out on your other phones. This phone stays signed in. | Yei bɛyi wo afi wo fon afoforɔ no so. Fon yi deɛ, wobɛtena mu. |
| `account.done.password` | Password changed. | Wɔasesa ahintasɛm no. |
| `account.done.phone` | Phone number changed. | Wɔasesa fon nɔma no. |
| `account.done.email` | Check your new email and tap the link to confirm it. | Hwɛ wo email foforɔ no na mia link no so si so dua. |
| `account.signOut` | Sign out | Fi mu |
| `account.signOutTitle` | Sign out? | Wopɛ sɛ wofi mu? |
| `account.signOutText` | Your records stay on this phone. You will need your password to sign in again. | Wo nkrataa bɛtena fon yi so. Wobɛhia wo ahintasɛm na woahyɛn mu bio. |
| `account.signOutAnyway` | Sign out anyway | Fi mu sa ara |
| `errors.offline` | No internet. Connect and try again. | Intanɛt nni hɔ. Fa bɔ ho na san bɔ mmɔden. |
| `errors.temporary` | The server isn't answering yet. Try again in a minute. | Server no nnya nnyee so. San bɔ mmɔden simma baako mu. |
| `errors.rateLimited` | Too many tries. Wait a few minutes and try again. | Wo bɔɔ mmɔden pii. Twɛn simma kakra na san bɔ mmɔden. |
| `errors.unexpected` | Something went wrong. Try again. | Biribi ankɔ yie. San bɔ mmɔden. |
| `errors.code.WRONG_LOGIN` | Wrong phone number, email or password. | Fon nɔma, email anaa ahintasɛm no nyɛ. |
| `errors.code.WRONG_PASSWORD` | That's not your current password. | Ɛnyɛ ahintasɛm a wode di dwuma seesei no. |
| `errors.code.PHONE_TAKEN` | This phone number already has an account. | Fon nɔma yi wɔ akawnt dada. |
| `errors.code.EMAIL_TAKEN` | This email already has an account. | Email yi wɔ akawnt dada. |
| `errors.code.INVALID_TOKEN` | This link has expired or has already been used. | Link yi abɔ ne bere so anaa wɔde adi dwuma dada. |
| `errors.code.TERMS_VERSION_MISMATCH` | The terms have just changed. Please read them again and accept. | Nhyehyɛeɛ no asesa seesei ara. Mesrɛ wo kenkan bio na gye tom. |
| `errors.code.NOTHING_TO_CONFIRM` | Your email is already confirmed. | Wo email ayɛ pi dada. |
| `errors.code.EMAIL_NOT_SENT` | Couldn't send the email. Try again later. | Yɛantumi ansoma email no. San bɔ mmɔden akyiri yi. |
| `errors.code.FORBIDDEN` | Your role can't do this. | Wo dibea ntumi nyɛ yei. |
| `errors.field.generic` | Check this and try again. | Hwɛ yei na san bɔ mmɔden. |
| `errors.field.name` | Enter your name (up to 60 letters). | Kyerɛw wo din (nkyerɛwdeɛ 60 mu). |
| `errors.field.phone` | Enter a valid mobile number, for example 024 123 4567. | Kyerɛw fon nɔma a ɛyɛ, sɛ nhwɛsoɔ 024 123 4567. |
| `errors.field.newPhone` | Enter a valid mobile number that is different from your current one. | Kyerɛw fon nɔma a ɛyɛ na ɛnyɛ deɛ wowɔ seesei. |
| `errors.field.email` | Enter a valid email address. | Kyerɛw email a ɛyɛ. |
| `errors.field.newEmail` | Enter a valid email that is different from your current one. | Kyerɛw email a ɛyɛ na ɛnyɛ deɛ wowɔ seesei. |
| `errors.field.businessName` | Enter the business name (up to 60 letters). | Kyerɛw adwuma no din (nkyerɛwdeɛ 60 mu). |
| `errors.field.password` | Use 8 to 128 characters, and not a very common password. | Fa nkyerɛwdeɛ 8 kɔsi 128, na ɛnyɛ ahintasɛm a nnipa pii de di dwuma. |
| `errors.field.newPassword` | Use 8 to 128 characters, not a very common password, and not your current one. | Fa nkyerɛwdeɛ 8 kɔsi 128, ɛnyɛ deɛ nnipa pii de di dwuma, na ɛnyɛ deɛ wowɔ seesei. |
| `errors.field.passwordEmpty` | Enter your password. | Kyerɛw wo ahintasɛm. |
| `errors.field.passwordsDiffer` | The two passwords don't match. | Ahintasɛm abien no nyɛ pɛ. |
| `errors.field.currentPassword` | Enter your current password. | Kyerɛw ahintasɛm a wode di dwuma seesei. |
| `errors.field.login` | Enter your phone number or email. | Kyerɛw wo fon nɔma anaa email. |
| `errors.field.language` | Choose a language. | Paw kasa. |
| `errors.field.country` | Choose a country. | Paw ɔman. |
| `errors.field.acceptTerms` | Tick the box to accept the privacy notice and terms. | Hyɛ ahwɛ no so na gye kokoam nkra ne nhyehyɛeɛ no tom. |


---

## FE3: the sync engine

### The phone's own key

When someone signs in (or signs up), the app makes a **key pair** for the business in the browser (`src/crypto/deviceKey.js`). The private key is *not extractable*: not even the app's own code can read it out, it can only ask the browser to sign with it. It's kept in that business's local database. The app then registers it with the server: it asks for a one-time challenge, signs it, and sends the public key with the person's password. The server answers with the phone's **device code** (like `HKP`), which will start every receipt number.

The password is used once and never stored. For a staff member's first sign-in the server only allows registration after they've chosen their own password and accepted the terms, so the new password waits **in memory only** until then, and is forgotten once registration has been tried, when those screens are left, or as soon as the app goes to the background. If registration couldn't happen (no internet), a banner offers **Register this phone** later.

### Signing every business request

`src/crypto/sign.js` builds the exact seven-line text from `api.md` (method, path and query, SHA-256 of the exact body, device, business, time, nonce) and signs it. The body is turned into text **once**, and that same text is hashed and sent, so the signature always matches what the server receives. A test checks the text against `api.md`'s own example.

Phones often have the wrong time. Every answer carries `X-Server-Time`, and `src/api/clock.js` keeps the difference, so the app signs with the **server's** time. If the server still says the clock is off, or that a nonce was used before, the helper signs again once with a fresh nonce.

### Saving, then sending

`src/sync/outbox.js` saves a change and its **operation** in **one transaction**: both or neither. The operation gets its `opId` right then, and it never changes, even when sent ten times: that's how the server recognises a repeat and answers "duplicate" instead of doing it twice.

`src/sync/engine.js` then **pushes** (sends up to 200 operations, oldest first) and **pulls** (fetches what changed since the phone's cursor):

- **saved / duplicate**: the phone's copy is updated and the operation leaves the outbox, in one transaction.
- **rejected**: it moves to **Needs attention**, marked **Not accepted**, and its record never counts in totals or lists as if it were saved (`countsAsSaved` in `src/sync/records.js`). It's never dropped silently.
- **no answer, a timeout, a 5xx**: *nothing changes*. Everything stays in the outbox and is sent again later. A server error is never treated as a rejection, because guessing "rejected" could lose a record, and retrying never can.
- **Pulling**: each page's rows **and** its cursor are saved in one transaction. If writing fails, the cursor doesn't move and the page comes again. If the server sends a kind of row this app doesn't know yet, pulling stops **without moving the cursor** ("Update the app to keep syncing") while sending carries on; after the update those rows arrive.

### When it syncs

`src/sync/scheduler.js`: on opening, every 3 minutes, right after a save, and when the network comes back. **Only one sync at a time**, even across several open tabs, using the browser's Web Locks. After a failure it waits 30 s, 1 min, 2 min, 5 min… plus up to **20% random extra**, and after reconnecting it waits 0–5 s at random, so a whole market's phones don't all wake the sleepy free server at the same instant.

### When the server says no

- **Session ended (401)**: everything is kept; "Sign in again" appears; after signing in, the waiting records are sent.
- **Access removed / phone removed**: only **that business's** data is deleted from the phone (`src/db/wipe.js`), after counting what was still unsent, and a notice says so honestly ("3 records that weren't sent were removed. Tell the shop owner."). Other businesses on the phone are untouched.
- **A different person signs in** (FE2's rule): once the previous person has nothing unsent, their business data is deleted before the newcomer's arrives.

### Checked against the real server (8 Nov 2026)

On the local backend: signing up registered the phone (code `HKP`); a change made online was sent; a change made in **airplane mode** showed "1 not sent" and was sent **once** when the network returned; a change the server refused appeared in **Needs attention** as "Not accepted"; after the session was ended, the waiting change was kept and sent after signing in again. The engine's tests (`src/sync/engine.test.js`, on a fake IndexedDB) also cover a lost answer resent as "duplicate", a failure halfway through a pull, and wiping one business but not another.

### The development-only test screen

`src/features/dev/DevSyncScreen.jsx` (More → "Dev: sync test", only when running `npm run dev`) changes the receipt note, or makes a change the server refuses, to watch sync work before the real screens exist. Production builds leave it out entirely (`import.meta.env.DEV`). It's used again for the two-phone test (FE3.5) and removed in FE12.

### Twi to check (FE3)

| Key | English | Draft Twi |
|---|---|---|
| `common.ok` | OK | Yoo |
| `device.defaultName` | Android phone | Android fon |
| `register.title` | Register this phone | Kyerɛw fon yi din |
| `register.lead` | To send your records, this phone needs its own key for the business. Type your password once to register it. Your records stay on this phone meanwhile. | Na woatumi de wo nkrataa akɔ no, ɛsɛ sɛ fon yi nya ne safoa a ɛyɛ adwuma no deɛ. Kyerɛw wo ahintasɛm prɛko pɛ na fa kyerɛw ne din. Wo nkrataa bɛtena fon yi so kɔsi saa bere no. |
| `register.button` | Register this phone | Kyerɛw fon yi din |
| `register.banner` | Register this phone to send your records. | Kyerɛw fon yi din na wo nkrataa nkɔ. |
| `register.done` | This phone is registered. Your records will be sent now. | Wɔakyerɛw fon yi din. Wo nkrataa bɛkɔ seesei. |
| `syncStatus.title` | Sync status | Nkrataa a ɛkɔ |
| `syncStatus.allSent` | All records sent | Wɔde nkrataa nyinaa akɔ |
| `syncStatus.notSent` | {n} not sent yet | {n} nnya nkɔeɛ |
| `syncStatus.lastSync` | Last sync: {time} | Ɛkɔɔ bere a ɛtwa toɔ: {time} |
| `syncStatus.neverSynced` | Not synced yet on this phone. | Ɛnnya nkɔeɛ fi fon yi so. |
| `syncStatus.thisPhone` | This phone: {code} | Fon yi: {code} |
| `syncStatus.syncNow` | Sync now | Fa kɔ seesei |
| `syncStatus.notPersistent` | This phone may clear the app's storage when it's short of space. Send your records often. | Fon yi bɛtumi apepa app no nneɛma bere a baabi asua. Fa wo nkrataa kɔ mpɛn pii. |
| `syncStatus.oldUnsent` | Some records have not been sent for {days} days. Connect to the internet to send them. | Nkrataa bi nnya nkɔeɛ nnafua {days}. Fa intanɛt bɔ ho na fa kɔ. |
| `syncStatus.updateApp` | Update the app to keep syncing. Your records are still being sent. | Fa app no foforɔ na ɛnkɔ so mfa nkrataa nkɔ. Wo nkrataa da so rekɔ. |
| `syncStatus.closing` | This business is closing. Records are no longer synced. | Adwuma yi retoto. Wɔmfa nkrataa nkɔ bio. |
| `attention.title` | Needs attention | Ɛhia sɛ wohwɛ |
| `attention.none` | Nothing needs attention. | Biribiara nhia sɛ wohwɛ. |
| `attention.notAccepted` | Not accepted | Wɔannye antom |
| `attention.reasonCode` | The server did not accept it ({code}). | Server no annye antom ({code}). |
| `attention.appProblem` | App problem: tell the developer. | App no wɔ ɔhaw: ka kyerɛ deɛ ɔyɛɛ app no. |
| `attention.tellOwner` | Tell the shop owner. | Ka kyerɛ sotɔɔ wura no. |
| `attention.doAgain` | Record it again correctly. | Kyerɛw bio yie. |
| `attention.markSeen` | Mark as seen | Mahu |
| `op.settings.update` | Business settings change | Adwuma nhyehyɛeɛ nsesaeɛ |
| `op.unknown` | A record | Krataa bi |
| `wipe.accessRemoved` | You no longer have access to {business}, so its records were removed from this phone. | Wontumi nhyɛ {business} mu bio, enti wɔayi ne nkrataa afi fon yi so. |
| `wipe.deviceRevoked` | This phone was removed from {business}, so its records were removed from this phone. | Wɔayi fon yi afi {business} mu, enti wɔayi ne nkrataa afi fon yi so. |
| `errors.code.VALIDATION_FAILED` | Something in it was not allowed. | Biribi wɔ mu a wɔmma ho kwan. |
| `errors.code.INVALID_PAYLOAD` | The app sent it wrongly. | App no de ankɔ yie. |
| `errors.code.UNKNOWN_OPERATION` | The server does not know this kind of record yet. | Server no nnim krataa saa bi. |
| `errors.code.OP_ID_CONFLICT` | The app sent two different records with the same number. | App no de nkrataa abien a ɛnsɛ de nɔma koro kɔeɛ. |
| `errors.code.CHALLENGE_INVALID` | The registration took too long. Try again. | Din kyerɛw no dii bere pii. San bɔ mmɔden. |
| `errors.code.DEVICE_KEY_INVALID` | The phone could not make its key. Try again. | Fon no antumi anyɛ ne safoa. San bɔ mmɔden. |
| `errors.code.DEVICE_ID_TAKEN` | Try registering again. | San bɔ mmɔden kyerɛw ne din. |
| `errors.code.NO_BUSINESS` | You're not part of any business any more. | Wonka adwuma biara ho bio. |
| `splash.loading` | Opening… (read aloud on the opening splash) | Ɛrebue… |

---

## FE3.5: the two-phone torture test

The sync engine has to survive real life before any feature screen is built on it: two phones offline at once, signal lost halfway through sending, the app closed during a save, the same setting changed on two phones, a person removed, a phone revoked, a session that ends, an update with records still waiting. **No feature screens (FE5 onwards) until every case below passes on real phones.**

### Before you start

- [ ] The app is **deployed on Vercel**, and its address opens on both phones.
- [ ] On Render, **`CLIENT_URL` and `APP_URL`** are set to the real Vercel address.
- [ ] The backend's **proxy re-check** is done (server plan, BE1 Part B, "Proxy hops, measured twice") and `TRUST_PROXY` updated.
- [ ] The backend's **fix for the pull** (`500 INTERNAL_ERROR` on every page with rows, found on 8 Nov 2026) is deployed on Render.
- [ ] Two Android phones (or one phone and a laptop browser), each with the app installed from the Vercel address, and you know the owner's phone number and password.
- [ ] **No real trader is using the app.** The test build is only allowed while that's true.
- [ ] The **temporary test build** is live at the Vercel address (`VITE_SYNC_TEST_SCREEN=1`): every screen shows a "TEST BUILD" banner, and More has "Dev: sync test".
- [ ] A test shop with **no products** (the app can't store product rows until FE5; it would stop pulling and say "Update the app").

### Rehearsal on the computer (8 Nov 2026)

Three separate Chrome profiles played three phones (the owner on phone A and phone B, a sales associate on phone C), against the **local** backend only, through `npm run dev`. Changes were made with the development-only test screen (More → "Dev: sync test", which only exists in `npm run dev`).

**First runs:** every pull with rows answered `500 INTERNAL_ERROR`. The backend project fixed it the same day.

**Final results, with the fixed server (8–9 Nov 2026). Every case passed:**

| Case | Result |
|---|---|
| Set-up: the owner on two phones, each with its own key | **Passed** (for example codes `UZ4` and `CRV`) |
| 1. Both offline, a different change on each, then reconnect: everything on both, once | **Passed**: both phones show both changes; version 19 → 21 |
| 2. The network cut while sending (the server saved it, the answer was lost) | **Passed**: the change stayed in the outbox, was sent again and applied once; version 23 → 24 |
| 3. The app closed in the middle of a save | **Passed**: after reopening, the change was whole and waiting, then sent; version 25 |
| 4. The same setting changed on both phones offline: the last one sent wins everywhere | **Passed**: both phones ended with phone B's value; version 21 → 23. `ChangeLog` (read by the backend project, 9 Nov): phone B's change (v22 → v23) is marked `conflict: true`, as the plan now says |
| 5a. A person removed by the owner: wiped, and the notice counts the unsent records | **Passed**: "You no longer have access to FE3.5 Test Shop, so its records were removed from this phone. 1 record that wasn't sent was removed. Tell the shop owner." (wording corrected after the run); no business database left on the phone |
| 5b. A phone revoked by the owner: wiped on its next sync | **Passed** |
| 6. Session ended while offline: kept, sent after signing in again | **Passed**: "Sign in again" shown, the change kept, sent once, and the other phone received it; version 25 → 26 |
| 7. An app update with a record not sent: nothing lost | **Passed**: the update prompt appeared, and after **Update now** the record was still waiting, then sent once; version 26 → 27. The API was blocked to keep the record unsent, and the "new version" was a copy of the build with its service worker file changed |
| Staff first sign-in registers the phone with the kept password | **Passed** (code `XBF`) |
| A staff phone's settings change is refused → "Needs attention" | **Passed**: "Not accepted", "Tell the shop owner." |

**What this doesn't prove:** these were Chrome profiles on one computer with simulated network loss, so the real-phone checklist below is still required. FE5 stays blocked until it passes.

**What the rehearsal changed in the app:**
- While syncs keep failing, the header chip shows "Connecting…" until one succeeds, so a phone never looks up to date when it can't fetch other phones' changes.
- When the owner removes someone, their app can learn it from "who am I" (`GET /api/auth/me`) **before** any sync gets `ACCESS_REMOVED`. It now wipes that business's data in that case too, with the same notice and unsent count (`src/auth/session.js`, tested in `session.test.js`). Before this fix, the removed person saw "You're not part of any business any more" but the shop's records stayed on their phone.

### On real phones (waiting for me)

Use the deployed app on two phones signed in as the **owner** (phone A and phone B), and a third person as a sales associate for 5a. "Airplane mode" means the phone's own airplane mode. Changes are made with the test screen (More → "Dev: sync test") in the temporary test build.

| # | Steps | Pass when | Status |
|---|---|---|---|
| 1 | Both phones in airplane mode. Phone A changes the receipt note, phone B the shop phone. Turn airplane mode off on both, open the app, wait a minute (or Sync now). | Both phones show **both** changes; Sync status on both says "All records sent"; nothing appears twice. | Passed (10 Nov 2026): both devices showed both changes, nothing doubled |
| 2 | On phone A, make a change, tap Sync now, and switch airplane mode **on** while the chip says "Sending…". Then switch it off. | The change is on the server once (phone B shows it once); phone A's outbox empties; nothing in "Needs attention". | Passed: the signal was cut while sending; version 12 on both, applied once |
| 3 | On phone A, make a change and close the app straight away (swipe it away). Open it again. | The change is either fully there (and then sent) or not there at all; never half a record. | Passed: after swiping the app away the change was whole, then sent. `ChangeLog` not read (production) |
| 4 | Both phones in airplane mode. Both change the **same** setting to different values. Reconnect phone A first, wait for it to sync, then phone B. | Both phones end with **phone B's** value. The backend confirms `ChangeLog` marks **phone B's** change `conflict: true`: the later change, the one that arrived with an out-of-date `baseVersion`. It still wins. | Passed: both ended with the laptop's words, version 14. `ChangeLog` not read (production); the conflict mark was confirmed in the rehearsal |
| 5a | On the owner's test screen, **Add sales associate** (a name and a real-looking number); note the temporary password. The associate signs in on a third phone or a second Chrome profile (own password, terms, PIN). The associate goes offline and makes a change. The owner taps **Remove** next to the associate. The associate goes back online. | The associate's phone says it no longer has access and **how many unsent records were removed**; the business's data is gone from that phone. | Passed for the data (only `shopbook-app` left on the removed person's device). The red notice was missing: a timing bug, fixed in the code on 10 Nov, to be confirmed after the next deploy |
| 5b | On phone A's test screen, tap **Remove phone** next to phone B's code. Phone B opens the app with internet. | Phone B says "This phone was removed from…" and the business's data is gone from it. | Passed: "This phone was removed from Ami's couture…" and the data was gone |
| 6 | Make phone A's session end while it's in airplane mode (for example change the password on phone B, which signs out other phones), then on phone A make a change offline. Turn airplane mode off. | Phone A keeps working and shows "Sign in again"; after signing in, the change is sent once. | Passed after a fix: the change was kept and sent; it needed "Sync now" after signing in again. Fixed the same day (syncing restarts when you sign in), and confirmed on the phone in check 7 |
| 7 | With phone A in airplane mode and a change not sent, publish a new version of the app; when phone A shows "A new version is ready", tap **Update now**. Then turn airplane mode off. | After the update the change is still "not sent", then it's sent once; nothing is lost. | Passed: the unsent change survived the update, then was sent **by itself** after signing in, version 11 |
| 8 | Before 5a's removal: on the associate's test screen, save a receipt note. | It's refused and appears in "Needs attention" as "Not accepted", with "Tell the shop owner." | Passed: "Not accepted · Your role can't do this. · Tell the shop owner." |

**Real-device run, 10 Nov 2026:** one Android phone (code `2RZ`) and a laptop in Chrome (`FUM`), with a second Chrome profile as the sales associate (`YCZ`), on the deployed test build ("Ami's couture"). Every check passed. Three app bugs were found and fixed the same day:
- After signing in again, waiting records weren't sent until the next save or "Sync now". Now syncing restarts as soon as you sign in (confirmed on the phone).
- "A new version is ready" didn't appear on the PIN lock and other step screens. Now it does.
- A removed person's notice (with the unsent count) could be lost when two parts of the app wiped the data at once. Now the wipe saves the notice itself (tested; to confirm on a device after the next deploy).

**FE3.5 complete (10 Nov 2026).** The production `ChangeLog` (versions 9 and 14) was not read: this run used the real deployed app, and neither project runs anything against production. The owner chose to rely on the evidence already there: in the rehearsal the backend read the local `ChangeLog` and showed the conflict mark on the later change and every change applied once; on the devices every version went up by exactly one per change and both devices always agreed. The removed person's notice (bug fixed 10 Nov) is confirmed when the FE3.5 cases are repeated after FE5.

### After the phone test

- [x] **Undo the test build the same day**, even if some cases still need repeating: remove `VITE_SYNC_TEST_SCREEN` in Vercel and redeploy. (Done 10 Nov 2026.)
- [x] Check the live address: `npm run check:no-test-screen -- https://<the Vercel address>` must say `OK`. (10 Nov: "OK: no test screen or TEST BUILD banner in https://shopbook-frontend-eight.vercel.app (6 files checked, 4 scripts)".)
- [x] On each phone, tap **Update now** and check the "TEST BUILD" banner has gone. (10 Nov: gone on the phone and the laptop.)

When you've done them, paste what you saw and Claude Code will record the results here.

### Twi plural forms to check

Texts with a number now have one form for 1 and one for every other number. `t('pin.wrong', { count: 3 })` picks the form using the language's rule in `src/i18n/languages.js`, and `npm run check:i18n` fails if a plural is missing a form, or if the code counts a text with no plural forms. **These Twi forms are drafts by Claude Code for a Twi speaker to check, along with the rule itself: is "one" only for exactly 1, and is one form each for 1 and for more the right split in Twi?**

| Key | English | Draft Twi | Checked |
|---|---|---|---|
| `takeOver.blocked.one` | {name} has {count} record not sent. Connect to the internet to send it first. | {name} wɔ krataa {count} a wɔmmɛmanee. Fa intanɛt bɔ ho na fa kɔ kane. | Waiting for a Twi speaker |
| `takeOver.blocked.other` | {name} has {count} records not sent. Connect to the internet to send them first. | {name} wɔ nkrataa {count} a wɔmmɛmanee. Fa intanɛt bɔ ho na fa kɔ kane. | Waiting for a Twi speaker |
| `pin.wrong.one` | Wrong PIN. {count} try left. | PIN no nyɛ. Mmɔdenbɔ {count} na aka. | Waiting for a Twi speaker |
| `pin.wrong.other` | Wrong PIN. {count} tries left. | PIN no nyɛ. Mmɔdenbɔ {count} na aka. | Waiting for a Twi speaker |
| `account.signOutUnsent.one` | {count} record is not sent yet. It stays on this phone, but it will only be sent after you sign in again. | Krataa {count} nnya nkɔeɛ. Ɛbɛtena fon yi so, nanso wɔbɛsoma bere a woahyɛn mu bio nko ara. | Waiting for a Twi speaker |
| `account.signOutUnsent.other` | {count} records are not sent yet. They stay on this phone, but they will only be sent after you sign in again. | Nkrataa {count} nnya nkɔeɛ. Wɔbɛtena fon yi so, nanso wɔbɛsoma wɔn bere a woahyɛn mu bio nko ara. | Waiting for a Twi speaker |
| `account.signOutSure.one` | Are you sure? {count} record is still not sent. | Wo ho akokwaw? Krataa {count} nnya nkɔeɛ. | Waiting for a Twi speaker |
| `account.signOutSure.other` | Are you sure? {count} records are still not sent. | Wo ho akokwaw? Nkrataa {count} nnya nkɔeɛ. | Waiting for a Twi speaker |
| `wipe.unsentLost.one` | {count} record that wasn't sent was removed. Tell the shop owner. | Wɔayi krataa {count} a wɔmmɛmanee. Ka kyerɛ sotɔɔ wura no. | Waiting for a Twi speaker |
| `wipe.unsentLost.other` | {count} records that weren't sent were removed. Tell the shop owner. | Wɔayi nkrataa {count} a wɔmmɛmanee. Ka kyerɛ sotɔɔ wura no. | Waiting for a Twi speaker |

### Twi to check (test build)

| Key | English | Draft Twi | Checked |
|---|---|---|---|
| `testBuild.banner` | TEST BUILD: for testing only, not for real shop records | TEST BUILD: sɔhwɛ nko ara, ɛnyɛ sotɔɔ nkrataa ankasa | Waiting for a Twi speaker |

---

## FE5: products, sizes and prices

### Where products live

The **Stock** tab is now the product list (FE6 adds the stock screens on top of it): search as you type, buttons for each type, each product's stock and retail price. Owner and manager add, edit and hide products; a sales associate only views them. The owner also sees **"Cost price needed"** (products a manager added, who can't set costs) and every cost price; nobody else's phone ever receives one (the server leaves `costMinor` out of their rows).

### Saving offline, and what "Not sent yet" means for products

Adding or editing a product saves `product.upsert` (and one `size.upsert` per size) in the outbox, in **one transaction** with any starting stock. The screens show the server's copy with those unsent changes laid on top, exactly like settings, so a new product appears at once with **"Not sent yet"**. If the server refuses it, it leaves the outbox for **Needs attention** ("Not accepted") and is no longer shown: it never counts as saved. An edit sends only the fields that changed, with the version the phone had (`baseVersion`).

When the server saves a product, the phone updates its own copy straight away from the answer, so nothing vanishes if the next pull is slow. Warnings the server sends with it (for example "You already have a product with this name", when another phone added the same product offline) are kept and shown on the product's page until seen.

### Stock without storing a number

Stock is **never stored as a number**, on the server or the phone. It's always worked out from the stock movements and counts with one rule (`src/lib/stockRule.js`, from `api.md`): the latest count plus the movements after it, ordered by when they were **recorded** (then by id), never by when they arrived. The app tests its copy against the **same shared examples** the server uses, read straight from `docs/api.md`, so the two can't drift.

So lists open fast, each size's stock is kept ready in `stockLevels` and worked out again **in the same transaction** as whatever changed it: a save, a pulled page, or a refused record (which stops counting). Starting stock is an `opening` movement for each box with a number; an empty box sends nothing.

### Prices, sizes and checks

Prices are typed as text and read by their digits with the business's currency rules (never floating point). Sizes come from ready-made ranges (`GET /api/reference`) or are typed with commas, and always show in their natural order. Each size can have its own price; empty means "the product's price". The form checks everything `api.md` checks (name 1–80 characters, prices in range, whole or half yards, at most 60 sizes) and **warns** without blocking: wholesale above retail, below cost (owner only), a name you already use.

### Browser walk-through results (FE5, 17 Nov 2026)

Run once on the laptop, at 390px, against the **local** backend only (three separate Chrome profiles as three phones: owner, manager, sales associate). All 21 checks passed:

| Check | Result |
|---|---|
| Owner adds a shoe with sizes 40–42, prices and starting stock 5, empty, 2 → 7 pairs; the empty box made no stock (AC1, AC5, AC7) | Passed |
| Sizes in natural order, each with its stock and "Out of stock" / "Low stock" (AC12) | Passed |
| Sent to the server (outbox empty) | Passed |
| A duplicate name is warned about, with "Open it" (AC4) | Passed |
| An empty name and missing prices are refused in words (AC2, AC17) | Passed |
| Fabric by the yard: only whole or half yards, shown as "2.5 yards"; wholesale above retail warned (AC13, AC15, AC18) | Passed |
| A size with its own price (AC19) | Passed |
| A size added later, with new stock (AC10) | Passed |
| A size with stock can't be removed; one at 0 can (AC11) | Passed |
| Hiding takes a product off the list; "Show hidden products" shows it (AC27, AC28) | Passed |
| History shows who changed what (AC30) | Passed |
| Search ignores capitals and extra spaces (AC22) | Passed |
| Nothing found: says so, with "Add" for owner and manager (AC25) | Passed |
| **Airplane mode:** a new product saved at once with "Not sent yet", then sent when back online | Passed |
| A manager never sees cost prices, and none are stored on the manager's phone (AC20, AC31) | Passed |
| A manager's product appears in the owner's "Cost price needed" (AC17) | Passed |
| A manager sees the history, without cost | Passed |
| A sales associate only views products: no Add, Edit, Prices, Remove, Hide or History (AC31) | Passed |
| Twi at 360px and 130% text: product list, product page, product form (nothing wider than the screen, title clear of the sync chip) | Passed |

Fixed along the way: the sync chip could slide over the screen title at 130% text (it now wraps in its own space), and the ready-made size ranges showed their English names in Twi (the app now has its own names for them).

### Checks still to do on real devices (FE5)

| Check | Status |
|---|---|
| Search with 2,000 products in under half a second on a **low-end Android phone** (AC23). On the laptop: under 50 ms per search in the tests | Waiting for me |
| The FE3.5 cases again after FE5: the same product edited on two phones offline, so the last one sent wins | Waiting for me |

### Twi to check (FE5)

| Key | English | Draft Twi | Checked |
|---|---|---|---|
| `common.yes` | Yes | Aane | Waiting for a Twi speaker |
| `common.no` | No | Daabi | Waiting for a Twi speaker |
| `field.optional` | Optional | Ɛho nhia | Waiting for a Twi speaker |
| `money.error.empty` | Enter an amount. | Kyerɛw sika dodoɔ. | Waiting for a Twi speaker |
| `money.error.format` | Use numbers only, for example 120.50. | Fa nɔma nko ara, sɛ nhwɛsoɔ 120.50. | Waiting for a Twi speaker |
| `money.error.decimals` | Use at most 2 numbers after the point. | Fa nɔma 2 pɛ wɔ tɔnk no akyi. | Waiting for a Twi speaker |
| `money.error.tooLarge` | That amount is too large. | Sika no dɔɔso dodo. | Waiting for a Twi speaker |
| `quantity.error.format` | Use whole numbers. | Fa nɔma a ɛyɛ mua. | Waiting for a Twi speaker |
| `quantity.error.halfOnly` | Use whole or half yards (for example, 2.5). | Fa yaad mua anaa fa (sɛ nhwɛsoɔ 2.5). | Waiting for a Twi speaker |
| `quantity.error.tooLarge` | That quantity is too large (up to 100,000). | Dodoɔ no dɔɔso dodo (kɔsi 100,000). | Waiting for a Twi speaker |
| `unit.piece.one` | {qty} piece | {qty} baako | Waiting for a Twi speaker |
| `unit.piece.other` | {qty} pieces | {qty} ahodoɔ | Waiting for a Twi speaker |
| `unit.pair.one` | {qty} pair | {qty} pɛɛ | Waiting for a Twi speaker |
| `unit.pair.other` | {qty} pairs | {qty} pɛɛ | Waiting for a Twi speaker |
| `unit.set.one` | {qty} set | {qty} sɛt | Waiting for a Twi speaker |
| `unit.set.other` | {qty} sets | {qty} sɛt | Waiting for a Twi speaker |
| `unit.dozen.one` | {qty} dozen | {qty} dɔsɛn | Waiting for a Twi speaker |
| `unit.dozen.other` | {qty} dozen | {qty} dɔsɛn | Waiting for a Twi speaker |
| `unit.yard.one` | {qty} yard | {qty} yaad | Waiting for a Twi speaker |
| `unit.yard.other` | {qty} yards | {qty} yaad | Waiting for a Twi speaker |
| `unit.custom` | {qty} {label} | {qty} {label} | Waiting for a Twi speaker |
| `sizeRange.shoes_eu` | Shoe sizes (30–46) | Mpaboa kɛseɛ (30–46) | Waiting for a Twi speaker |
| `sizeRange.clothing_letters` | Clothing sizes (XS–XXXL) | Ntadeɛ kɛseɛ (XS–XXXL) | Waiting for a Twi speaker |
| `sizeRange.children_years` | Children's ages (1Y–12Y) | Mmofra mfeɛ (1Y–12Y) | Waiting for a Twi speaker |
| `app.tagline` | Every sale, safely kept. | Adetɔn biara, wɔakora so yie. | Waiting for a Twi speaker |
| `stock.left` | {qty} left | {qty} aka | Waiting for a Twi speaker |
| `stock.status.low` | Low stock | Aka kakra | Waiting for a Twi speaker |
| `stock.status.out` | Out of stock | Asa | Waiting for a Twi speaker |
| `stock.status.belowZero` | Below zero: check the shelf | Ɛkɔ ase sene hwee: hwɛ dan no so | Waiting for a Twi speaker |
| `product.title` | Product | Adeɛ | Waiting for a Twi speaker |
| `product.find` | Find a product | Hwehwɛ adeɛ | Waiting for a Twi speaker |
| `product.none` | No products yet. | Nneɛma biara nni hɔ seesei. | Waiting for a Twi speaker |
| `product.noneHere` | No products here. | Nneɛma biara nni ha. | Waiting for a Twi speaker |
| `product.noMatch` | No products match "{query}". | Adeɛ biara nhyia "{query}". | Waiting for a Twi speaker |
| `product.add` | Add product | Fa adeɛ ka ho | Waiting for a Twi speaker |
| `product.addNamed` | Add "{name}" | Fa "{name}" ka ho | Waiting for a Twi speaker |
| `product.edit` | Edit product | Sesa adeɛ no | Waiting for a Twi speaker |
| `product.notFound` | This product is not on this phone. | Adeɛ yi nni fon yi so. | Waiting for a Twi speaker |
| `product.showHidden` | Show hidden products | Kyerɛ nneɛma a wɔde asie | Waiting for a Twi speaker |
| `product.showVisible` | Show products for sale | Kyerɛ nneɛma a wɔtɔn | Waiting for a Twi speaker |
| `product.costNeeded.one` | {count} product needs a cost price | Adeɛ {count} hia ne tɔ-boɔ | Waiting for a Twi speaker |
| `product.costNeeded.other` | {count} products need a cost price | Nneɛma {count} hia wɔn tɔ-boɔ | Waiting for a Twi speaker |
| `product.costNeededTitle` | Cost price needed | Tɔ-boɔ a ɛhia | Waiting for a Twi speaker |
| `product.costNeededLead` | These products have no cost price yet, so profit can't be worked out for them. Tap one to add it. | Nneɛma yi nni tɔ-boɔ, enti yɛntumi mmu wɔn mfasoɔ. Mia baako so na fa boɔ no ka ho. | Waiting for a Twi speaker |
| `product.costNeededNone` | Every product has a cost price. | Adeɛ biara wɔ ne tɔ-boɔ. | Waiting for a Twi speaker |
| `product.type` | Type | Ahodoɔ | Waiting for a Twi speaker |
| `productType.all.label` | All | Ne nyinaa | Waiting for a Twi speaker |
| `productType.clothing.label` | Clothing | Ntadeɛ | Waiting for a Twi speaker |
| `productType.shoes.label` | Shoes | Mpaboa | Waiting for a Twi speaker |
| `productType.fabric.label` | Fabric | Ntoma | Waiting for a Twi speaker |
| `productType.other.label` | Other | Afoforɔ | Waiting for a Twi speaker |
| `product.name` | Product name | Adeɛ no din | Waiting for a Twi speaker |
| `product.designName` | Design name | Nwene no din | Waiting for a Twi speaker |
| `product.unit` | Sold by the | Wɔtɔn no sɛ | Waiting for a Twi speaker |
| `product.unit.piece` | Piece | Baako | Waiting for a Twi speaker |
| `product.unit.pair` | Pair | Pɛɛ | Waiting for a Twi speaker |
| `product.unit.set` | Set | Sɛt | Waiting for a Twi speaker |
| `product.unit.dozen` | Dozen | Dɔsɛn | Waiting for a Twi speaker |
| `product.unit.yard` | Yard | Yaad | Waiting for a Twi speaker |
| `product.unit.custom` | My own word | Me ankasa asɛmfua | Waiting for a Twi speaker |
| `product.unitLabel` | Your word for the unit | Wo asɛmfua ma susudua no | Waiting for a Twi speaker |
| `product.section.what` | The product | Adeɛ no | Waiting for a Twi speaker |
| `product.section.sizes` | Sizes | Kɛseɛ | Waiting for a Twi speaker |
| `product.section.prices` | Prices | Ɛboɔ | Waiting for a Twi speaker |
| `product.section.opening` | Starting stock | Nneɛma a ɛwɔ hɔ mfiaseɛ | Waiting for a Twi speaker |
| `product.sizes` | Sizes | Kɛseɛ | Waiting for a Twi speaker |
| `product.sizeMode.range` | Ready-made | Deɛ wɔayɛ dada | Waiting for a Twi speaker |
| `product.sizeMode.custom` | My own | Me deɛ | Waiting for a Twi speaker |
| `product.sizeMode.none` | No sizes | Kɛseɛ biara nni hɔ | Waiting for a Twi speaker |
| `product.range` | Size range | Kɛseɛ ahodoɔ | Waiting for a Twi speaker |
| `product.rangeFirst` | From | Efi | Waiting for a Twi speaker |
| `product.rangeLast` | To | Kɔsi | Waiting for a Twi speaker |
| `product.noRanges` | Ready-made sizes need the internet once. Type your own sizes instead. | Kɛseɛ a wɔayɛ dada hia intanɛt prɛko. Kyerɛw wo deɛ mmom. | Waiting for a Twi speaker |
| `product.customSizes` | Sizes | Kɛseɛ | Waiting for a Twi speaker |
| `product.customSizesHint` | Separate them with commas, for example 1Y, 2Y, 3Y | Fa koma tetew mu, sɛ nhwɛsoɔ 1Y, 2Y, 3Y | Waiting for a Twi speaker |
| `product.sizesPreview.one` | {count} size: {sizes} | Kɛseɛ {count}: {sizes} | Waiting for a Twi speaker |
| `product.sizesPreview.other` | {count} sizes: {sizes} | Kɛseɛ {count}: {sizes} | Waiting for a Twi speaker |
| `product.retail` | Retail price | Ketewa-tɔn boɔ | Waiting for a Twi speaker |
| `product.wholesale` | Wholesale price | Akɛseɛ-tɔn boɔ | Waiting for a Twi speaker |
| `product.wholesaleHint` | Optional. If empty, wholesale sales use the retail price. | Ɛho nhia. Sɛ ɛyɛ hwee a, akɛseɛ-tɔn de ketewa-tɔn boɔ di dwuma. | Waiting for a Twi speaker |
| `product.cost` | Cost price | Tɔ-boɔ | Waiting for a Twi speaker |
| `product.costHint` | Only you can see this. | Wo nko ara na wohu yei. | Waiting for a Twi speaker |
| `product.sameAsRetail` | Same as retail | Ɛte sɛ ketewa-tɔn boɔ | Waiting for a Twi speaker |
| `product.costMissing` | Cost price needed | Tɔ-boɔ hia | Waiting for a Twi speaker |
| `product.openingHint` | How many you have now. Leave a box empty if you have none. | Dodoɔ a wowɔ seesei. Sɛ wonni bi a, gyae ahwɛ no hwee. | Waiting for a Twi speaker |
| `product.openingOne` | Quantity now | Dodoɔ seesei | Waiting for a Twi speaker |
| `product.openingFor` | Size {size}: quantity now | Kɛseɛ {size}: dodoɔ seesei | Waiting for a Twi speaker |
| `product.inStock` | In stock | Ɛwɔ hɔ | Waiting for a Twi speaker |
| `product.ownPrice` | own price | ne boɔ ankasa | Waiting for a Twi speaker |
| `product.sizePrices` | Prices | Ɛboɔ | Waiting for a Twi speaker |
| `product.sizePricesTitle` | Prices for size {size} | Kɛseɛ {size} boɔ | Waiting for a Twi speaker |
| `product.sizePricesHint` | Leave a price empty to use the product's price. | Gyae boɔ bi hwee na de adeɛ no boɔ adi dwuma. | Waiting for a Twi speaker |
| `product.removeSize` | Remove | Yi fi hɔ | Waiting for a Twi speaker |
| `product.removeSizeTitle` | Remove size {size}? | Yi kɛseɛ {size} fi hɔ? | Waiting for a Twi speaker |
| `product.removeSizeText` | It will no longer be offered for sale. Past sales still show it. | Wɔrentɔn bio. Adetɔn a atwam da so kyerɛ. | Waiting for a Twi speaker |
| `product.sizeHasStock` | This size still has {qty} in stock, so it can't be removed. | Kɛseɛ yi da so wɔ {qty}, enti wɔntumi nnyi. | Waiting for a Twi speaker |
| `product.sizeRemoved` | Size {size} removed. | Wɔayi kɛseɛ {size}. | Waiting for a Twi speaker |
| `product.addSize` | Add size | Fa kɛseɛ ka ho | Waiting for a Twi speaker |
| `product.sizeLabel` | Size | Kɛseɛ | Waiting for a Twi speaker |
| `product.sizeQuantity` | Quantity now | Dodoɔ seesei | Waiting for a Twi speaker |
| `product.sizeAdded` | Size {size} added. | Wɔde kɛseɛ {size} aka ho. | Waiting for a Twi speaker |
| `product.hide` | Hide product | Fa adeɛ no sie | Waiting for a Twi speaker |
| `product.show` | Show product again | Kyerɛ adeɛ no bio | Waiting for a Twi speaker |
| `product.hidden` | Hidden. It won't be offered for sale. | Wɔde asie. Wɔrentɔn. | Waiting for a Twi speaker |
| `product.shownAgain` | It's offered for sale again. | Wɔretɔn bio. | Waiting for a Twi speaker |
| `product.hiddenNote` | This product is hidden: it isn't offered for sale. Past sales still show it. | Wɔde adeɛ yi asie: wɔntɔn. Adetɔn a atwam da so kyerɛ. | Waiting for a Twi speaker |
| `product.openIt` | Open it | Bue | Waiting for a Twi speaker |
| `product.history` | History | Abakɔsɛm | Waiting for a Twi speaker |
| `product.historyNone` | No changes recorded yet. | Nsesaeɛ biara nni hɔ seesei. | Waiting for a Twi speaker |
| `product.historyOffline` | The history needs the internet. Connect and try again. | Abakɔsɛm no hia intanɛt. Fa bɔ ho na san bɔ mmɔden. | Waiting for a Twi speaker |
| `product.historyAdded` | Product added | Wɔde adeɛ no kaa ho | Waiting for a Twi speaker |
| `product.historyChanged` | Product changed | Wɔsesaa adeɛ no | Waiting for a Twi speaker |
| `product.historySize` | Size {size} | Kɛseɛ {size} | Waiting for a Twi speaker |
| `product.historyConflict` | Changed on two phones at once | Wɔsesaa wɔ fon abien so prɛko | Waiting for a Twi speaker |
| `product.field.name` | Name | Din | Waiting for a Twi speaker |
| `product.field.label` | Size | Kɛseɛ | Waiting for a Twi speaker |
| `product.field.type` | Type | Ahodoɔ | Waiting for a Twi speaker |
| `product.field.unit` | Unit | Susudua | Waiting for a Twi speaker |
| `product.field.unitLabel` | Unit word | Susudua asɛmfua | Waiting for a Twi speaker |
| `product.field.retailMinor` | Retail price | Ketewa-tɔn boɔ | Waiting for a Twi speaker |
| `product.field.wholesaleMinor` | Wholesale price | Akɛseɛ-tɔn boɔ | Waiting for a Twi speaker |
| `product.field.costMinor` | Cost price | Tɔ-boɔ | Waiting for a Twi speaker |
| `product.field.isHidden` | Hidden | Wɔde asie | Waiting for a Twi speaker |
| `product.field.isActive` | For sale | Wɔtɔn | Waiting for a Twi speaker |
| `product.field.lowStockLevelUnits` | Low stock level | Aka-kakra dodoɔ | Waiting for a Twi speaker |
| `product.field.lowStockWarnings` | Low stock warnings | Aka-kakra kɔkɔbɔ | Waiting for a Twi speaker |
| `product.warning.WHOLESALE_ABOVE_RETAIL` | The wholesale price is higher than the retail price. | Akɛseɛ-tɔn boɔ no boro ketewa-tɔn boɔ no so. | Waiting for a Twi speaker |
| `product.warning.BELOW_COST` | This price is below your cost price. | Saa boɔ yi sua sene wo tɔ-boɔ. | Waiting for a Twi speaker |
| `product.warning.PRODUCT_NAME_DUPLICATE` | You already have a product with this name. | Wowɔ adeɛ a ne din te saa dada. | Waiting for a Twi speaker |
| `product.warning.SIZE_LABEL_DUPLICATE` | This product already has this size. | Adeɛ yi wɔ saa kɛseɛ yi dada. | Waiting for a Twi speaker |
| `product.error.nameEmpty` | Enter a product name. | Kyerɛw adeɛ no din. | Waiting for a Twi speaker |
| `product.error.nameLong` | Use a shorter name (up to 80 characters). | Fa din tiaa (nkyerɛwdeɛ 80 mu). | Waiting for a Twi speaker |
| `product.error.type` | Choose a type. | Paw ahodoɔ. | Waiting for a Twi speaker |
| `product.error.unit` | Choose how it is sold. | Paw sɛdeɛ wɔtɔn no. | Waiting for a Twi speaker |
| `product.error.fabricUnit` | Fabric is sold by the piece or by the yard. | Wɔtɔn ntoma sɛ baako anaa yaad. | Waiting for a Twi speaker |
| `product.error.unitLabel` | Enter the unit's name (up to 20 characters). | Kyerɛw susudua no din (nkyerɛwdeɛ 20 mu). | Waiting for a Twi speaker |
| `product.error.retailRequired` | Enter the retail price. | Kyerɛw ketewa-tɔn boɔ. | Waiting for a Twi speaker |
| `product.error.priceRange` | Use a price from 0.01 to 1,000,000.00. | Fa boɔ a ɛfi 0.01 kɔsi 1,000,000.00. | Waiting for a Twi speaker |
| `product.error.costRequired` | Enter the cost price. | Kyerɛw tɔ-boɔ. | Waiting for a Twi speaker |
| `product.error.fabricSizes` | Fabric has no sizes. | Ntoma nni kɛseɛ. | Waiting for a Twi speaker |
| `product.error.tooManySizes` | A product can have at most 60 sizes. | Adeɛ biara ntumi nnya kɛseɛ boro 60. | Waiting for a Twi speaker |
| `product.error.sizeLabel` | Enter the size (up to 20 characters). | Kyerɛw kɛseɛ no (nkyerɛwdeɛ 20 mu). | Waiting for a Twi speaker |
| `product.error.noSizes` | Type at least one size, or choose "No sizes". | Kyerɛw kɛseɛ baako pɛ, anaa paw "Kɛseɛ biara nni hɔ". | Waiting for a Twi speaker |
| `product.error.unitLocked` | This product already has stock, so it can't switch between yards and other units. | Adeɛ yi wɔ nneɛma dada, enti wɔntumi nsesa nfi yaad mu nkɔ susudua foforɔ mu. | Waiting for a Twi speaker |
| `product.error.noShop` | Connect to the internet once so this phone knows your shop, then add the stock. | Fa intanɛt bɔ ho prɛko na fon yi nhu wo sotɔɔ, na afei fa nneɛma no ka ho. | Waiting for a Twi speaker |
| `op.product.upsert` | Product change | Adeɛ nsesaeɛ | Waiting for a Twi speaker |
| `op.size.upsert` | Size change | Kɛseɛ nsesaeɛ | Waiting for a Twi speaker |
| `op.stock.create` | Stock entry | Nneɛma a wɔde aka ho | Waiting for a Twi speaker |
| `errors.code.NOT_FOUND` | It no longer exists on the server. | Ɛnni server no so bio. | Waiting for a Twi speaker |
| `errors.code.ID_TAKEN` | The app sent a number that was already used. | App no de nɔma a wɔde adi dwuma dada kɔeɛ. | Waiting for a Twi speaker |
| `errors.code.SIZES_NOT_ALLOWED` | Fabric has no sizes. | Ntoma nni kɛseɛ. | Waiting for a Twi speaker |
| `errors.code.UNIT_LOCKED` | This product already has stock, so it can't switch between yards and other units. | Adeɛ yi wɔ nneɛma dada, enti wɔntumi nsesa nfi yaad mu nkɔ susudua foforɔ mu. | Waiting for a Twi speaker |
| `errors.code.SIZE_HAS_STOCK` | This size still has stock, so it can't be removed. | Kɛseɛ yi da so wɔ nneɛma, enti wɔntumi nnyi. | Waiting for a Twi speaker |

## FE6: stock

### Where stock lives

The **Stock** tab is still the product list, now with stock on top. Under the search there are **All · Low · Out of stock · Below zero** buttons; a product appears under one when **any** of its sizes is in that state, and its label names the sizes when only some are ("Out of stock: 42"). The owner and managers also see two rows at the top, **"Check the shelf"** and **"Low stock"**, and a small number on the Stock tab's icon: how many sizes are low or out of stock (a screen reader says "5 low"). To stay quick on cheap phones the list shows 50 products, then **Show more**.

On a product's page, owner and manager get **Stock in** (the main button), **Take out** and **Count**; tapping a size's name opens its **stock history**. A sales associate sees the same stock and labels, but none of these buttons, lists or the badge; typing a stock screen's address sends them back to the Stock tab, and the server refuses their stock changes anyway.

### Every change is a permanent record

A delivery, a removal and a count are **never edited or deleted**. A mistake is balanced by another record (add stock, take out, or count again). So every one of them asks for a **confirmation** that says exactly what will be saved ("Add 3 pairs of size 40 and 4 pairs of size 41?", "Remove 5 × Black sandal, size 42: Damaged"). Each save writes the records, their outbox operations and the new stock level in **one transaction**: it works in airplane mode, and the product and size show **"Not sent yet"** until the outbox has sent them.

- **Stock in:** one box per size; an empty box means none came, and a delivery with nothing in it can't be saved. The owner can type a new cost price on the same screen (it's a product edit, saved in the same transaction); a manager never sees a cost field.
- **Take out:** choose the size, how many and a reason (Other needs a note). Taking out more than the phone shows is **not blocked** (decided 17 Nov 2026): the confirmation warns "This phone shows only 2 in stock. Take out 5 anyway?", and the server saves it and marks it below zero.
- **Count:** the phone's number is **hidden** until you've typed what's on the shelf, so you count what's really there. Then it shows "Counted 6, expected 8: −2" and asks for a reason; a match is saved as "Checked, correct". What's sent is the number **counted**, what the phone showed and its sync cursor, **never a difference**: the difference is worked out from the records each time, so it corrects itself when another phone's sale arrives late. If a pull changes the stock in the moment between showing and saving, nothing is saved and the screen asks again.

### The lists

- **Low stock:** every low or out-of-stock size, out of stock first, then the lowest compared with its level. Hidden products and products with warnings off are left out. A product can have **its own level** (for example 10 yards for a popular fabric) or warnings off, in the product form's "Low stock warning".
- **Check the shelf:** every size below zero, with the records that took it there (in the current stretch below zero) and **Count now** / **Stock in**. A size leaves the list by itself when a count or a delivery brings it back.
- **A size's history:** every movement and count, newest first, with who and when, the reason and the note; counts show their worked-out difference and "Check this count" when a record near it arrived late. It's built from what the phone pulled, so it works offline. **Names:** the server sends the owner's and managers' phones a names-only **`teamMember`** row for everyone who joined the business (never a phone number or email; kept in a new local table, Dexie version 4). History shows "You" for your own records and the person's name for everyone else's, even after they've been removed. A sales associate's phone gets no names.

### Browser walk-through (FE6)

Run on 17 Nov 2026 on the laptop at 390px, against the **local** backend only (separate Chrome profiles as the owner's, a manager's and a sales associate's phones):

| Check | Result |
|---|---|
| Stock in: a box per size (empty = none came; nothing at all can't be saved), a confirmation first, the owner's new cost price (AC1–AC5) | Passed |
| Every size updates at once and shows "Not sent yet" until sent; the delivery and the new cost reach the server (AC1, AC18) | Passed |
| Fabric: whole or half yards only (1.3 refused, 1.5 accepted), shown as "4 yards" (AC3, AC15) | Passed |
| Take out: a reason is required, Other needs a note; 5 out of 2 warns "This phone shows only 2 in stock. Take out 5 anyway?" and saves on confirm; the size then shows "−3 pairs left" and "Below zero: check the shelf" (AC6–AC8, AC16) | Passed |
| Check the shelf lists that size with "Removed −5 · You · time" (AC24) | Passed |
| Count: the phone's number is hidden until the count is typed; "Counted 6, expected 8: −2"; a reason is required; a matching count is "Checked, correct" (AC10, AC11) | Passed |
| Counting the shelf (Count now) takes the size off Check the shelf; the removal and counts reach the server | Passed |
| Low stock list (out of stock first), the number on the Stock tab, and the Out of stock / Below zero filters (AC14, AC19, AC21) | Passed |
| A size's history, newest first: the count with its difference and reason, the delivery with its note, the starting stock, who and when (AC25) | Passed |
| A product's own level (10 pairs) makes its sizes low; warnings off takes it off the list (AC20, AC22) | Passed |
| **Airplane mode:** stock in saved at once with "Not sent yet", then sent when back online (AC18) | Passed |
| A manager adds stock with no cost field; history says "You" for theirs and the owner's **name** for the owner's (`teamMember`) | Passed |
| A sales associate sees stock but no Stock in, Take out, Count, lists or badge; typing those addresses goes back to the Stock tab (AC26) | Passed (second try, see below) |
| Twi at 360px and 130% text: product list, product page, stock in, take out, count (after Check), low stock, check the shelf, history, product form | Passed |

**Notes from the run:**
- The first sales-associate phone wasn't registered after its first sign-in, so it showed **"Register this phone"** and couldn't sync. Registering by tapping that banner (one password) worked at once, and a second new associate registered automatically. The app forgets the password as soon as the sign-in steps end or the phone goes to the background (on purpose: a password is never kept), so a timing hiccup leaves the banner instead; nothing is lost. I couldn't see the server's answer for the first try.
- My first Twi checks were wrong: the test set the language in a way the app undoes, so they looked at English screens. Redone properly (and with the Twi PIN screen unlocked): all nine screens passed in Twi.
- The Twi screens showed **dates in English** ("Tue 17 Nov"). Fixed: day and month names now come from the dictionaries ("Benada 17 Obubuo"), on every screen that shows a date. The times still say "am"/"pm" (see the Twi list).

### Checks still to do on real devices (FE6)

| Check | Status |
|---|---|
| The stock list opens and filters in under a second with 2,000 products on a **low-end Android phone** (AC17). On the laptop the lists and filters take well under 200 ms in the tests | Waiting for me |

### Twi to check (FE6)

| Key | English | Draft Twi | Checked |
|---|---|---|---|
| `stock.filter.label` | Show | Kyerɛ | Waiting for a Twi speaker |
| `stock.filter.all` | All | Ne nyinaa | Waiting for a Twi speaker |
| `stock.filter.low` | Low | Aka kakra | Waiting for a Twi speaker |
| `stock.filter.out` | Out of stock | Asa | Waiting for a Twi speaker |
| `stock.filter.belowZero` | Below zero | Ɛkɔ ase sene hwee | Waiting for a Twi speaker |
| `stock.checkShelfRow.one` | {count} size to check on the shelf | Kɛseɛ {count} a ɛsɛ sɛ wohwɛ dan no so | Waiting for a Twi speaker |
| `stock.checkShelfRow.other` | {count} sizes to check on the shelf | Kɛseɛ {count} a ɛsɛ sɛ wohwɛ dan no so | Waiting for a Twi speaker |
| `stock.lowRow.one` | {count} size low or out of stock | Kɛseɛ {count} aka kakra anaa asa | Waiting for a Twi speaker |
| `stock.lowRow.other` | {count} sizes low or out of stock | Kɛseɛ {count} aka kakra anaa asa | Waiting for a Twi speaker |
| `stock.badge` | {n} low | {n} aka kakra | Waiting for a Twi speaker |
| `stock.showMore` | Show more | Kyerɛ pii | Waiting for a Twi speaker |
| `stock.in` | Stock in | Nneɛma ba mu | Waiting for a Twi speaker |
| `stock.out` | Take out | Yi fi mu | Waiting for a Twi speaker |
| `stock.count` | Count | Kan | Waiting for a Twi speaker |
| `stock.sizeLabel` | Size {size} | Kɛseɛ {size} | Waiting for a Twi speaker |
| `stock.permanentNote` | Stock records can't be changed after saving. | Wontumi nsesa nneɛma ho nsɛm no bio wɔ akorae akyi. | Waiting for a Twi speaker |
| `stock.note` | Note | Nsɛm tiawa | Waiting for a Twi speaker |
| `stock.in.title` | Stock in | Nneɛma ba mu | Waiting for a Twi speaker |
| `stock.in.hint` | Type how many arrived for each size. Leave a box empty if none came. | Kyerɛw dodoɔ a aba ma kɛseɛ biara. Gyae adaka no hunu sɛ biribiara amma a. | Waiting for a Twi speaker |
| `stock.in.quantity` | Quantity that arrived | Dodoɔ a aba | Waiting for a Twi speaker |
| `stock.in.noteHint` | For example, the supplier's name. | Sɛ nhwɛsoɔ, deɛ ɔde bae no din. | Waiting for a Twi speaker |
| `stock.in.cost` | New cost price | Tɔ-boɔ foforɔ | Waiting for a Twi speaker |
| `stock.in.costHint` | Only if the supplier's price changed. Now: {amount}. | Sɛ deɛ ɔtɔn ma wo no boɔ asesa nko ara. Seesei: {amount}. | Waiting for a Twi speaker |
| `stock.in.costHintNone` | Only if the supplier's price changed. | Sɛ deɛ ɔtɔn ma wo no boɔ asesa nko ara. | Waiting for a Twi speaker |
| `stock.in.confirmTitle` | Add this stock? | Fa saa nneɛma yi ka ho? | Waiting for a Twi speaker |
| `stock.in.confirmLine` | {qty} of size {size} | {qty}, kɛseɛ {size} | Waiting for a Twi speaker |
| `stock.in.confirmCost` | New cost price: {amount} | Tɔ-boɔ foforɔ: {amount} | Waiting for a Twi speaker |
| `stock.in.confirm` | Add stock | Fa ka ho | Waiting for a Twi speaker |
| `stock.in.done` | Stock added. | Wɔde aka ho. | Waiting for a Twi speaker |
| `stock.error.enterQuantity` | Enter a quantity. | Kyerɛw dodoɔ. | Waiting for a Twi speaker |
| `stock.error.atLeastOne` | Enter at least 1. | Kyerɛw baako anaa deɛ ɛboro so. | Waiting for a Twi speaker |
| `stock.error.noneEntered` | Type a quantity for at least one size. | Kyerɛw dodoɔ ma kɛseɛ baako, anyɛ yie koraa. | Waiting for a Twi speaker |
| `stock.error.chooseSize` | Choose a size. | Paw kɛseɛ. | Waiting for a Twi speaker |
| `stock.error.chooseReason` | Choose a reason. | Paw deɛ ɛmaa ɛbaa saa. | Waiting for a Twi speaker |
| `stock.error.noteRequired` | Write what happened. | Kyerɛw deɛ ɛsii. | Waiting for a Twi speaker |
| `stock.error.noteLong` | Keep the note to 200 characters. | Ma nsɛm no nnsene nkyerɛwdeɛ 200. | Waiting for a Twi speaker |
| `stock.out.title` | Take out stock | Yi nneɛma fi mu | Waiting for a Twi speaker |
| `stock.chooseSize` | Which size? | Kɛseɛ bɛn? | Waiting for a Twi speaker |
| `stock.out.quantity` | How many? | Dodoɔ sɛn? | Waiting for a Twi speaker |
| `stock.reasonLabel` | Why? | Adɛn? | Waiting for a Twi speaker |
| `stock.removal.damaged.label` | Damaged | Asɛe | Waiting for a Twi speaker |
| `stock.removal.lost.label` | Lost or stolen | Ayera anaa wɔawia | Waiting for a Twi speaker |
| `stock.removal.supplier_return.label` | Returned to supplier | Wɔde asan akɔma deɛ ɔtɔnee | Waiting for a Twi speaker |
| `stock.removal.used.label` | Used or given away | Wɔde adi dwuma anaa wɔde ama | Waiting for a Twi speaker |
| `stock.removal.other.label` | Other | Foforɔ | Waiting for a Twi speaker |
| `stock.out.confirmTitle` | Take this out? | Yi yei fi mu? | Waiting for a Twi speaker |
| `stock.out.confirmLine` | Remove {qty} × {name}, size {size}: {reason} | Yi {qty} × {name}, kɛseɛ {size}: {reason} | Waiting for a Twi speaker |
| `stock.out.confirmLineOne` | Remove {qty} × {name}: {reason} | Yi {qty} × {name}: {reason} | Waiting for a Twi speaker |
| `stock.out.moreThanShown` | This phone shows only {shown} in stock. Take out {want} anyway? | Fon yi kyerɛ sɛ {shown} pɛ na aka. Wobɛyi {want} ara? | Waiting for a Twi speaker |
| `stock.out.confirm` | Take out | Yi fi mu | Waiting for a Twi speaker |
| `stock.out.done` | Stock taken out. | Wɔayi afi mu. | Waiting for a Twi speaker |
| `stock.count.title` | Count stock | Kan nneɛma | Waiting for a Twi speaker |
| `stock.count.onShelf` | How many are on the shelf? | Dodoɔ sɛn na ɛwɔ dan no so? | Waiting for a Twi speaker |
| `stock.count.hint` | Count what you see. The phone's number shows after you type yours. | Kan deɛ wohunu. Fon no dodoɔ bɛda adi wo kyerɛw wo deɛ wie a. | Waiting for a Twi speaker |
| `stock.count.check` | Check | Hwɛ | Waiting for a Twi speaker |
| `stock.count.result` | Counted {counted}, expected {expected}: {diff} | Wokan {counted}, na yɛhwɛ kwan {expected}: {diff} | Waiting for a Twi speaker |
| `stock.count.correct` | Checked, correct | Wɔahwɛ, ɛyɛ pɛ | Waiting for a Twi speaker |
| `stock.count.save` | Save count | Kora akontaa no | Waiting for a Twi speaker |
| `stock.count.done` | Count saved. | Wɔakora akontaa no. | Waiting for a Twi speaker |
| `stock.count.changed` | The stock changed while you were counting: the phone now shows {qty}. Choose a reason, or count again. | Nneɛma no sesaeɛ berɛ a na worekan: afei fon no kyerɛ {qty}. Paw deɛ ɛmaa ɛbaa saa, anaa san kan bio. | Waiting for a Twi speaker |
| `stock.count.again` | Count again | San kan bio | Waiting for a Twi speaker |
| `stock.countReason.damaged.label` | Damaged | Asɛe | Waiting for a Twi speaker |
| `stock.countReason.lost_or_stolen.label` | Lost or stolen | Ayera anaa wɔawia | Waiting for a Twi speaker |
| `stock.countReason.miscounted_before.label` | Miscounted before | Wɔkan no mfomsoɔ kane | Waiting for a Twi speaker |
| `stock.countReason.other.label` | Other | Foforɔ | Waiting for a Twi speaker |
| `stock.history.title` | Stock history | Nneɛma abakɔsɛm | Waiting for a Twi speaker |
| `stock.history.none` | No stock records yet. | Nneɛma ho nsɛm biara nni hɔ. | Waiting for a Twi speaker |
| `stock.history.count` | Count | Akontaa | Waiting for a Twi speaker |
| `stock.history.checkCount` | Check this count: a sale near the count time arrived late | Hwɛ akontaa yi: adetɔn bi a ɛbɛn akontaa berɛ no baa akyiri | Waiting for a Twi speaker |
| `stock.type.opening` | Starting stock | Mfitiaseɛ nneɛma | Waiting for a Twi speaker |
| `stock.type.restock` | Added | Wɔde aka ho | Waiting for a Twi speaker |
| `stock.type.sale` | Sold | Wɔatɔn | Waiting for a Twi speaker |
| `stock.type.return_in` | Returned | Wɔde asan aba | Waiting for a Twi speaker |
| `stock.type.exchange_in` | Exchanged in | Wɔsesaa de baa mu | Waiting for a Twi speaker |
| `stock.type.exchange_out` | Exchanged out | Wɔsesaa de kɔeɛ | Waiting for a Twi speaker |
| `stock.type.removal` | Removed | Wɔayi | Waiting for a Twi speaker |
| `stock.flag.belowZeroOnArrival` | Stock was below zero when this arrived | Na nneɛma no akɔ ase sene hwee berɛ a yei baeɛ | Waiting for a Twi speaker |
| `stock.flag.clockSkew` | The phone's clock looked wrong | Na ɛte sɛ fon no dɔn nyɛ pɛ | Waiting for a Twi speaker |
| `stock.who.you` | You | Wo | Waiting for a Twi speaker |
| `stock.who.someone` | Someone else | Obi foforɔ | Waiting for a Twi speaker |
| `stock.low.title` | Low stock | Nneɛma a aka kakra | Waiting for a Twi speaker |
| `stock.low.none` | Nothing is low or out of stock. | Biribiara nnsua na biribiara nsaeɛ. | Waiting for a Twi speaker |
| `stock.shelf.title` | Check the shelf | Hwɛ dan no so | Waiting for a Twi speaker |
| `stock.shelf.hint` | These show below zero. Count the shelf, or add stock that arrived. | Yeinom kyerɛ sɛ ɛkɔ ase sene hwee. Kan deɛ ɛwɔ dan no so, anaa fa nneɛma a aba ka ho. | Waiting for a Twi speaker |
| `stock.shelf.none` | Nothing to check. | Biribiara nni hɔ a ɛsɛ sɛ wohwɛ. | Waiting for a Twi speaker |
| `stock.shelf.took` | Took it below zero: | Deɛ ɛmaa ɛkɔɔ ase sene hwee: | Waiting for a Twi speaker |
| `stock.shelf.countNow` | Count now | Kan seesei | Waiting for a Twi speaker |
| `stock.lowWarning.section` | Low stock warning | Kɔkɔbɔ sɛ aka kakra | Waiting for a Twi speaker |
| `stock.lowWarning.on` | Warn me when it's low | Bɔ me kɔkɔ sɛ aka kakra a | Waiting for a Twi speaker |
| `stock.lowWarning.level` | Warn at (in {unit}) | Bɔ kɔkɔ wɔ (wɔ {unit} mu) | Waiting for a Twi speaker |
| `stock.lowWarning.hint` | Leave it empty to use the shop's level ({qty}). | Gyae no hunu na fa sotɔɔ no deɛ ({qty}). | Waiting for a Twi speaker |
| `date.day.sun` | Sun | Kwasiada | Waiting for a Twi speaker |
| `date.day.mon` | Mon | Dwoada | Waiting for a Twi speaker |
| `date.day.tue` | Tue | Benada | Waiting for a Twi speaker |
| `date.day.wed` | Wed | Wukuada | Waiting for a Twi speaker |
| `date.day.thu` | Thu | Yawoada | Waiting for a Twi speaker |
| `date.day.fri` | Fri | Fiada | Waiting for a Twi speaker |
| `date.day.sat` | Sat | Memeneda | Waiting for a Twi speaker |
| `date.month.jan` | Jan | Ɔpɛpɔn | Waiting for a Twi speaker |
| `date.month.feb` | Feb | Ɔgyefoɔ | Waiting for a Twi speaker |
| `date.month.mar` | Mar | Ɔbɛnem | Waiting for a Twi speaker |
| `date.month.apr` | Apr | Oforisuo | Waiting for a Twi speaker |
| `date.month.may` | May | Kotonimma | Waiting for a Twi speaker |
| `date.month.jun` | Jun | Ayɛwohomumu | Waiting for a Twi speaker |
| `date.month.jul` | Jul | Kutawonsa | Waiting for a Twi speaker |
| `date.month.aug` | Aug | Ɔsanaa | Waiting for a Twi speaker |
| `date.month.sep` | Sep | Ɛbɔ | Waiting for a Twi speaker |
| `date.month.oct` | Oct | Ahinime | Waiting for a Twi speaker |
| `date.month.nov` | Nov | Obubuo | Waiting for a Twi speaker |
| `date.month.dec` | Dec | Ɔpɛnimma | Waiting for a Twi speaker |
| (question) | Times: "2:49 pm" | Should Twi screens keep "am"/"pm", or use something else? | Waiting for a Twi speaker |

## FE4: team and phones

### Two owner-only screens

**More → Team** lists the owner first, then everyone else with their phone number, role and status in words: "Hasn't signed in yet", "Waiting for them to accept", "Declined", "Removed". Tapping a person offers only what the server allows: **Change role**, **Reset password** or **Remove** for someone active; **Cancel invitation** for someone invited; **Send again** for someone who declined or was removed. The owner has no buttons: a business has exactly one owner, who can't be changed or removed.

**More → Phones** lists every phone registered for the business: its name and code, whose it is, when it was last seen, and "Active" or "Paused for 15 minutes after failed checks". The phone you're holding says **This phone**. **Remove this phone** is for a lost or stolen phone. Removed phones are under their own heading, **Removed phones**, closed until you open it.

Managers and sales associates don't see these screens; typing their address leads back to More, and the server refuses their team and phone requests anyway.

### These changes need the internet

Adding, removing, resetting and revoking are **server requests**, not records saved on the phone, because they must take effect at once (a removed person loses access on their very next request). So while offline the lists still open (they're the copies the phone pulled last time), but every button is greyed out with **"Needs internet"**. When online, the screens also ask the server for the fresh lists, which add what the pulled copies don't have ("Hasn't signed in yet", last seen); those fresh answers are only shown, never stored. After every change the phone syncs, so its stored lists catch up.

### What removing really does

Removing a person (or a phone) **keeps everything they've already sent**: their sales, stock changes and the rest stay in the shop's records. But their phone is **cleared** of this shop's records the next time it connects, so anything still **unsent** on it is lost. The confirmations say exactly that, so the owner can ask the person to send everything first when that's possible.

### The temporary password is never kept

When the owner adds someone new, or resets a password, the server sends a **temporary password** once. The app shows it large, as plain text (not in a box the browser could offer to save), with "Give this to them in person. It won't be shown again." It lives only in that open sheet: it's never written to the phone's database, localStorage or the browser's history, and it's gone when the sheet closes (a test checks all of this). If it's lost, use Reset password again.

### Browser walk-through (FE4)

Run on 19 Nov 2026 on the laptop at 390px, against the **local** backend only (separate Chrome profiles as the owner's and managers' phones):

| Check | Result |
|---|---|
| More shows Team and Phones to the owner; a manager sees neither, and their addresses lead back to More | Passed |
| Add staff checks the form first; a new person's temporary password is shown once, as text with no input box; it was found **nowhere** in the browser afterwards (localStorage, sessionStorage, history, every IndexedDB database); the team shows "Hasn't signed in yet" (AC7) | Passed |
| The same number again: "This person is already in your team." under the phone number | Passed |
| **The new manager signs in on another phone and must choose their own password first** (FE4 Done when, AC8) | Passed |
| Change role: "Make … a sales associate? It changes on their phone the next time it connects.", then "… is now a sales associate." (AC9) | Passed |
| Reset password: a confirmation ("signed out on every phone"), then a new temporary password shown once (AC34) | Passed |
| Phones: this phone is marked; the removal confirmation says what is kept and what is lost; the phone moves under "Removed phones" (collapsed) | Passed |
| **Removing a phone: on its next sync it's refused (`DEVICE_REVOKED`), clears this shop's records and key, and says "This phone was removed from …"** (FE4 Done when) | Passed (second run, see below) |
| Remove a person (sent records kept, unsent lost), Send again ("Waiting for them to accept"), Cancel invitation (AC7, AC10) | Passed |
| **Airplane mode:** the lists still show with "No internet: this list is from the last time you were online"; Add staff and Remove this phone are greyed out with "Needs internet" | Passed |
| Twi at 360px and 130% text: More, Team, Add staff, Phones | Passed |

**Notes from the run:**
- In the first run the phone-removal check came **after** a password reset, and a reset signs the person out everywhere: so that phone's next sync got "Your sign-in has ended" (which the server checks first) instead of "phone removed". That's correct; the check was redone in the right order with a new manager, and passed.
- After its records are cleared, a removed phone still belongs to a person who's still in the team, so the app opens a **new, empty** database for the shop and offers "Register this phone" (a new device with a new code, as `api.md` allows). It was checked to hold no records and no key.
- The first run's Send again and Twi checks failed because of my test script's timing (a message replaced too quickly; the language switched too soon after going back online), not the app; both passed when run properly.

### Twi to check (FE4)

| Key | English | Draft Twi | Checked |
|---|---|---|---|
| `team.title` | Team | Adwumayɛfoɔ | Waiting for a Twi speaker |
| `team.add` | Add staff | Fa adwumayɛni ka ho | Waiting for a Twi speaker |
| `team.add.note` | If this number already has an account, they get an invitation instead, and you won't see their account's details. | Sɛ nɔma yi wɔ akawnt dada a, wɔbɛfrɛ wɔn mmom, na worenhunu wɔn akawnt ho nsɛm. | Waiting for a Twi speaker |
| `team.needsInternet` | Needs internet | Ɛhia intanɛt | Waiting for a Twi speaker |
| `team.offline` | No internet: this list is from the last time you were online. Changes need internet. | Intanɛt nni hɔ: saa nsɛm yi fi berɛ a wowɔ intanɛt so akyire no. Nsakraeɛ hia intanɛt. | Waiting for a Twi speaker |
| `team.role.owner` | Owner | Wura | Waiting for a Twi speaker |
| `team.role.manager` | Manager | Ɔhwɛfoɔ | Waiting for a Twi speaker |
| `team.role.associate` | Sales associate | Adetɔnfoɔ | Waiting for a Twi speaker |
| `team.roleLabel` | Role | Dwumadie | Waiting for a Twi speaker |
| `team.roleHint.manager` | A manager adds products and stock and sees every sale, but never cost prices or profit. | Ɔhwɛfoɔ de nneɛma ka ho na ɔhunu adetɔn biara, nanso ɔnhunu tɔ-boɔ anaa mfasoɔ da. | Waiting for a Twi speaker |
| `team.roleHint.associate` | A sales associate sells and records repayments, and sees only their own sales. | Adetɔnfoɔ tɔn nneɛma na ɔkyerɛw ɛka a wɔatua, na ɔhunu n'ankasa adetɔn nko ara. | Waiting for a Twi speaker |
| `team.status.notSignedIn` | Hasn't signed in yet | Ɔnnya mmɛhyɛɛ mu | Waiting for a Twi speaker |
| `team.status.invited` | Waiting for them to accept | Yɛretwɛn sɛ ɔbɛgye atom | Waiting for a Twi speaker |
| `team.status.declined` | Declined | Wampene | Waiting for a Twi speaker |
| `team.status.removed` | Removed | Wɔayi no | Waiting for a Twi speaker |
| `team.action.role` | Change role | Sesa dwumadie | Waiting for a Twi speaker |
| `team.action.reset` | Reset password | Ma no password foforɔ | Waiting for a Twi speaker |
| `team.action.remove` | Remove | Yi no fi mu | Waiting for a Twi speaker |
| `team.action.cancel` | Cancel invitation | Twa frɛ no mu | Waiting for a Twi speaker |
| `team.action.sendAgain` | Send again | Frɛ no bio | Waiting for a Twi speaker |
| `team.confirm.role` | Make {name} a {role}? It changes on their phone the next time it connects. | Ma {name} nyɛ {role}? Ɛbɛsesa wɔ ne fon so berɛ a ɛbɛka intanɛt bio. | Waiting for a Twi speaker |
| `team.confirm.reset` | Give {name} a new temporary password? They'll be signed out on every phone and must choose their own password when they next sign in. | Ma {name} password foforɔ a ɛyɛ bere tiaa mu deɛ? Wɔbɛyi no afi fon biara so, na ɛsɛ sɛ ɔpaw n'ankasa password berɛ a ɔbɛhyɛ mu bio. | Waiting for a Twi speaker |
| `team.confirm.remove` | Remove {name}? Everything they've already sent is kept. Anything still unsent on their phone will be lost when it's cleared. | Yi {name} fi mu? Biribiara a wɔde amena dada no bɛtena hɔ. Deɛ wɔmmɛmanee wɔ ne fon so no bɛyera berɛ a wɔbɛpepa no. | Waiting for a Twi speaker |
| `team.confirm.cancel` | Cancel the invitation to {name}? | Twa frɛ a wɔde kɔmaa {name} no mu? | Waiting for a Twi speaker |
| `team.done.role` | {name} is now a {role}. | {name} ayɛ {role} seesei. | Waiting for a Twi speaker |
| `team.done.removed` | {name} was removed. | Wɔayi {name} afi mu. | Waiting for a Twi speaker |
| `team.done.cancelled` | The invitation to {name} was cancelled. | Wɔatwa frɛ a wɔde kɔmaa {name} no mu. | Waiting for a Twi speaker |
| `team.done.invited` | Invitation sent to {name}. They'll see it when they next sign in. | Wɔde frɛ akɔma {name}. Ɔbɛhunu berɛ a ɔbɛhyɛ mu bio. | Waiting for a Twi speaker |
| `team.done.added` | {name} was added. | Wɔde {name} aka ho. | Waiting for a Twi speaker |
| `team.tempPassword.title` | Temporary password for {name} | {name} password a ɛyɛ bere tiaa mu deɛ | Waiting for a Twi speaker |
| `team.tempPassword.give` | Give this to them in person. They type it exactly as shown, with the dash. | Fa ma no wɔ w'ankasa anim. Ɔbɛkyerɛw no sɛdeɛ ɛte, ne ntwamu no ka ho. | Waiting for a Twi speaker |
| `team.tempPassword.once` | It won't be shown again. If it's lost, use Reset password. | Wɔrenkyerɛ bio. Sɛ ɛyera a, fa Ma no password foforɔ. | Waiting for a Twi speaker |
| `team.tempPassword.next` | At their first sign-in they choose their own password. | Wɔn mfitiaseɛ hyɛmu no, wɔbɛpaw wɔn ankasa password. | Waiting for a Twi speaker |
| `team.tempPassword.done` | I've noted it | Makyerɛw agu hɔ | Waiting for a Twi speaker |
| `team.emailNotSent` | The email couldn't be sent. They can send the confirm link again after signing in. | Yɛantumi amena email no. Wɔbɛtumi asan de link no akɔ wɔ hyɛmu akyi. | Waiting for a Twi speaker |
| `team.field.name` | Their name | Ne din | Waiting for a Twi speaker |
| `team.field.phone` | Their phone number | Ne fon nɔma | Waiting for a Twi speaker |
| `team.field.phoneHint` | For example 024 123 4567. They sign in with it. | Sɛ nhwɛsoɔ 024 123 4567. Ɔde bɛhyɛ mu. | Waiting for a Twi speaker |
| `team.field.email` | Their email | Ne email | Waiting for a Twi speaker |
| `team.error.name` | Enter their name (up to 60 letters). | Kyerɛw ne din (nkyerɛwdeɛ 60 anaa nea ɛsua). | Waiting for a Twi speaker |
| `team.error.role` | Choose manager or sales associate. | Paw ɔhwɛfoɔ anaa adetɔnfoɔ. | Waiting for a Twi speaker |
| `team.error.ALREADY_MEMBER` | This person is already in your team. | Saa onipa yi wɔ wo adwumayɛfoɔ mu dada. | Waiting for a Twi speaker |
| `team.error.ALREADY_INVITED` | This person has already been invited. | Wɔafrɛ saa onipa yi dada. | Waiting for a Twi speaker |
| `team.error.EMAIL_TAKEN` | This email already belongs to another account. Leave it empty; they can add an email later. | Email yi yɛ akawnt foforɔ dea dada. Gyae no hunu; ɔbɛtumi de email aka ho akyiri yi. | Waiting for a Twi speaker |
| `team.error.RESET_NOT_ALLOWED` | This person also works in another shop, so you can't reset their password. They can use Forgot password with their email. | Saa onipa yi yɛ adwuma wɔ sotɔɔ foforɔ nso, enti wontumi mma no password foforɔ. Ɔbɛtumi de n'email ayɛ Wo werɛ afi password. | Waiting for a Twi speaker |
| `team.error.OWNER_CANNOT_CHANGE` | The owner can't be changed or removed. | Wontumi nsesa wura no anaa nyi no. | Waiting for a Twi speaker |
| `team.error.MEMBER_REMOVED` | This person is no longer in the team. | Saa onipa yi nni adwumayɛfoɔ no mu bio. | Waiting for a Twi speaker |
| `team.error.DEVICE_ALREADY_REVOKED` | This phone was already removed. | Wɔayi fon yi dada. | Waiting for a Twi speaker |
| `phones.title` | Phones | Fon ahodoɔ | Waiting for a Twi speaker |
| `phones.thisPhone` | This phone | Fon yi | Waiting for a Twi speaker |
| `phones.state.active` | Active | Ɛreyɛ adwuma | Waiting for a Twi speaker |
| `phones.state.paused` | Paused for 15 minutes after failed checks | Wɔasi ano simma 15 ɛfiri nhwehwɛmu a antumi akyi | Waiting for a Twi speaker |
| `phones.state.removed` | Removed | Wɔayi | Waiting for a Twi speaker |
| `phones.lastSeen` | Last seen {when} | Wɔhunuu no {when} | Waiting for a Twi speaker |
| `phones.today` | today | ɛnnɛ | Waiting for a Twi speaker |
| `phones.notSeen` | Not seen yet | Wɔnhunuu no da | Waiting for a Twi speaker |
| `phones.remove` | Remove this phone | Yi fon yi fi mu | Waiting for a Twi speaker |
| `phones.confirm` | Remove {name}? Records it has already sent are kept; anything still unsent on it will be lost. Use this if a phone is lost or stolen. | Yi {name} fi mu? Deɛ ɛde amena dada no bɛtena hɔ; deɛ ɛmmɛmanee wɔ so no bɛyera. Fa yei di dwuma sɛ fon ayera anaa wɔawia a. | Waiting for a Twi speaker |
| `phones.confirmMine` | This is the phone you're holding. It will clear this shop's records from itself the next time it syncs. | Yei ne fon a wokura no. Ɛbɛpepa sotɔɔ yi nsɛm afi ne so berɛ a ɛbɛmena nsɛm bio. | Waiting for a Twi speaker |
| `phones.done` | {name} was removed. It will be cleared the next time it connects. | Wɔayi {name}. Wɔbɛpepa no berɛ a ɛbɛka intanɛt bio. | Waiting for a Twi speaker |
| `phones.removedHeading` | Removed phones ({n}) | Fon a wɔayi ({n}) | Waiting for a Twi speaker |

### FE4 follow-up (21 Nov 2026)

To match `design.md` §7.5: each person on the Team screen has a round avatar with their initials and, when active, how many phones they use ("Team · 3 people" above the list), and **"This phone" has no Remove** (a lost phone is removed from another phone).

## FE7: selling (part A)

FE7 is built in two halves (decided 21 Nov 2026). **Part A**: choosing items, prices, paying in cash or MoMo, the confirmation, saving with a receipt number, and the "Sale saved" screen. **Part B**: customers and credit (with credit limits), sending receipts, today's sales list and details, and an unfinished sale surviving the app being closed.

### The sale rule: exactly the server's numbers

Every number on a sale is worked out with **api.md's sale rule**, in whole pesewas: the set price (retail, or wholesale, from the size's own price or the product's), each line's total (`quantity × price`, and for half yards rounded to the nearest pesewa, halves up), the subtotal, what's paid, what's left on credit. The server works everything out again and refuses a sale whose numbers differ, so the app tests its copy against **the same shared examples** the server uses, read from `docs/api.md` (half a yard at GH₵ 15.05 is GH₵ 7.53, shown before confirming). The phone never sends a cost price.

Each line also names **which price it used**: the version of the product (and size) the phone was showing, or, if this phone changed that price and the change isn't sent yet, that change's ID. That's how the server knows the seller wasn't wrong when the owner changed a price on another phone at the same moment ("Older price used").

### Receipt numbers and saving

A receipt number is **this phone's code and its own counter**: K7M-0001, K7M-0002… The counter is read and increased **inside the same transaction** as the sale, so two sales saved at the same instant can never share a number, and a number is never reused. A phone that isn't registered has no code, so it can't make receipt numbers: Sell says "Register this phone to sell (needs internet once)".

Confirming saves, in one transaction: the sale (its lines and payments inside it, with copies of each product's name, size and unit, so an old receipt never changes when a product is renamed), one stock movement per line (with the line's own ID, so the copy pulled later replaces it), the new stock levels, and the outbox operation. It works in airplane mode, and says "Saved on this phone · sends when online" until sent. If the server ever refuses a sale, the sale is marked "Not accepted" and its stock movements stop counting, so the stock comes back; it's in "Needs attention".

A sale is **permanent**: there is no edit or delete anywhere, on any screen or in any code. Mistakes are fixed with returns and exchanges (FE9).

### The screens

- **Sell:** Retail / Wholesale; "Find a product"; "Most sold this week" (from this phone's sales of the last 7 days); product cards. Tapping a size adds it with **quantity 1**; only yard products ask how many (half yards). Stock at 0 never blocks a sale: "Stock shows 0: tell the manager".
- **Review:** − / + or typed quantities; **Change price** with the set price still shown and a required note (Bargained, Regular customer, Damaged item, Bulk buyer, or your own words); "Below the wholesale price" in words. Payment offers **only the methods the business has switched on**; cash shows "Received … · Change …"; cash and MoMo together must add up exactly.
- **Confirm:** every line, the total and the payment, "A confirmed sale can't be changed.", **Back** and **Confirm sale**.
- **Sale saved:** the receipt in the one line format of `design.md` (business name and shop phone, number and time, lines, total, payment, receipt note, "Served by …") and **New sale**.

### Browser walk-through (FE7 part A)

Run on 23 Nov 2026 on the laptop at 390px, against the **local** backend only, as the owner:

| Check | Result |
|---|---|
| A cash sale: product, size (added with quantity 1), Review, Cash, the confirmation ("A confirmed sale can't be changed.", Back, Confirm sale), "Sale saved: KBC-0001" with the receipt (AC2, AC12, AC18–AC20). About 5 seconds on the laptop; **the 15-second check is on a real phone** | Passed |
| "Sale saved" has New sale and no Edit or Delete anywhere (AC20, AC23) | Passed |
| Two sales in a row: KBC-0001 then KBC-0002; stock went down at once (AC19) | Passed |
| Changed price: a note is required (quick note "Bargained"), "Below the wholesale price"; 2 × GH₵ 90.00 = GH₵ 180.00; cash and MoMo must add up (100 + 50 refused, 100 + 80 accepted); "Received GH₵ 200.00 · Change GH₵ 100.00" (AC8–AC10, AC13, AC14) | Passed |
| Half a yard of lace at GH₵ 15.05 shows the rounded **GH₵ 7.53** before confirming; the receipt says "0.5 yards × GH₵ 15.05" (sale rule, AC38) | Passed |
| Wholesale shows the wholesale prices on the cards (AC7) | Passed |
| **Airplane mode** (app already open): saved at once with "Saved on this phone · sends when online", sent when back online, and the note goes away (AC19) | Passed |
| The server accepted **every** sale: no "Needs attention" (so its totals matched the app's exactly) | Passed |
| Twi at 360px and 130% text: Sell, Review, the confirmation, Sale saved | Passed |

**Notes from the run:** the first tries of three checks failed because of my test script (it tapped sizes and the + button by the wrong text, and switched to airplane mode before the page had loaded, which only a real offline app can do); they passed once the script was fixed. The Twi screenshots showed the receipt number breaking at its hyphen ("KBC-" / "0004"); the heading now keeps it on one line.

### Twi to check (FE7)

| Key | English | Draft Twi | Checked |
|---|---|---|---|
| `sell.registerFirst` | Register this phone to sell (needs internet once). | Kyerɛw fon yi din na woatumi atɔn (ɛhia intanɛt prɛko pɛ). | Waiting for a Twi speaker |
| `sell.priceType` | Price | Boɔ | Waiting for a Twi speaker |
| `sell.priceType.retail` | Retail | Ketewa-tɔn | Waiting for a Twi speaker |
| `sell.priceType.wholesale` | Wholesale | Akesee-tɔn | Waiting for a Twi speaker |
| `sell.stockZero` | Stock shows 0: tell the manager. | Nneɛma no kyerɛ 0: ka kyerɛ ɔhwɛfoɔ no. | Waiting for a Twi speaker |
| `sell.added` | Added {name}. | Wɔde {name} aka ho. | Waiting for a Twi speaker |
| `sell.inSale` | {qty} in sale | {qty} wɔ adetɔn no mu | Waiting for a Twi speaker |
| `sell.items.one` | {count} item | Adeɛ {count} | Waiting for a Twi speaker |
| `sell.items.other` | {count} items | Nneɛma {count} | Waiting for a Twi speaker |
| `sell.review` | Review sale | Hwɛ adetɔn no | Waiting for a Twi speaker |
| `sell.mostSold` | Most sold this week | Deɛ wɔatɔn pii nnawɔtwe yi | Waiting for a Twi speaker |
| `sell.allProducts` | All products | Nneɛma nyinaa | Waiting for a Twi speaker |
| `sell.addToSale` | Add to sale | Fa ka adetɔn no ho | Waiting for a Twi speaker |
| `sell.less` | Less | Te so | Waiting for a Twi speaker |
| `sell.more` | More | Fa ka so | Waiting for a Twi speaker |
| `sell.howManyYards` | How many yards? | Yaad sɛn? | Waiting for a Twi speaker |
| `sell.reviewTitle` | Review sale | Hwɛ adetɔn no | Waiting for a Twi speaker |
| `sell.backToSell` | Back to Sell | San kɔ Tɔn | Waiting for a Twi speaker |
| `sell.nothingYet` | Nothing in the sale yet. | Biribiara nni adetɔn no mu. | Waiting for a Twi speaker |
| `sell.total` | Total | Ne nyinaa | Waiting for a Twi speaker |
| `sell.continue` | Continue | Toa so | Waiting for a Twi speaker |
| `sell.agreedAndSet` | {agreed} each · set price {set} | {agreed} baako biara · boɔ a wɔahyɛ {set} | Waiting for a Twi speaker |
| `sell.eachPrice` | {price} each | {price} baako biara | Waiting for a Twi speaker |
| `sell.belowWholesale` | Below the wholesale price. | Ɛwɔ akesee-tɔn boɔ ase. | Waiting for a Twi speaker |
| `sell.changePrice` | Change price | Sesa boɔ | Waiting for a Twi speaker |
| `sell.removeLine` | Remove | Yi fi mu | Waiting for a Twi speaker |
| `sell.payment` | Payment | Sika tua | Waiting for a Twi speaker |
| `sell.howPaid` | How did they pay? | Ɔde dɛn na ɛtuaeɛ? | Waiting for a Twi speaker |
| `sell.received` | Cash received | Sika a wɔde maeɛ | Waiting for a Twi speaker |
| `sell.change` | Received {received} · Change {change} | Wɔde maeɛ {received} · Nsesa {change} | Waiting for a Twi speaker |
| `sell.confirmTitle` | Confirm the sale | Si adetɔn no so dua | Waiting for a Twi speaker |
| `sell.confirmSale` | Confirm sale | Si so dua | Waiting for a Twi speaker |
| `sell.cantChange` | A confirmed sale can't be changed. | Wontumi nsesa adetɔn a wɔasi so dua. | Waiting for a Twi speaker |
| `sell.quantity` | Quantity of {name} | {name} dodoɔ | Waiting for a Twi speaker |
| `sell.changePriceFor` | Price of {name} | {name} boɔ | Waiting for a Twi speaker |
| `sell.setPrice` | Set price: {price} | Boɔ a wɔahyɛ: {price} | Waiting for a Twi speaker |
| `sell.agreedPrice` | Agreed price | Boɔ a mo apene so | Waiting for a Twi speaker |
| `sell.agreedHint` | Leave empty to use the set price. | Gyae no hunu na fa boɔ a wɔahyɛ no. | Waiting for a Twi speaker |
| `sell.noteLabel` | Why is the price different? | Adɛn nti na boɔ no yɛ soronko? | Waiting for a Twi speaker |
| `sell.note.bargained` | Bargained | Wɔto boɔ | Waiting for a Twi speaker |
| `sell.note.regular` | Regular customer | Daa adetɔfoɔ | Waiting for a Twi speaker |
| `sell.note.damaged` | Damaged item | Adeɛ a asɛe | Waiting for a Twi speaker |
| `sell.note.bulk` | Bulk buyer | Ɔtɔ pii | Waiting for a Twi speaker |
| `sell.note.own` | Type my own | Kyerɛw me deɛ | Waiting for a Twi speaker |
| `sell.note.ownLabel` | Your note | Wo nsɛm | Waiting for a Twi speaker |
| `sell.error.quantity` | Check the quantity. | Hwɛ dodoɔ no yie. | Waiting for a Twi speaker |
| `sell.error.noteNeeded` | Choose or type a note for the changed price. | Paw anaa kyerɛw nsɛm ma boɔ a wɔasesa no. | Waiting for a Twi speaker |
| `sell.error.bothAmounts` | Type both amounts. | Kyerɛw sika abien no nyinaa. | Waiting for a Twi speaker |
| `sell.error.mustAddUp` | The two amounts must add up to the total. | Sika abien no bom ɛsɛ sɛ ɛyɛ ne nyinaa. | Waiting for a Twi speaker |
| `sell.error.choosePayment` | Choose how they paid. | Paw ɔkwan a wɔfaa so tuaeɛ. | Waiting for a Twi speaker |
| `sell.receipt` | Receipt | Krataa | Waiting for a Twi speaker |
| `sell.stillOwed` | Still owed | Ɛka a aka | Waiting for a Twi speaker |
| `sell.servedBy` | Served by {name} | {name} na ɔsom wo | Waiting for a Twi speaker |
| `sell.newSale` | New sale | Adetɔn foforɔ | Waiting for a Twi speaker |
| `sell.saved` | Sale saved: {receipt} | Wɔakora adetɔn no: {receipt} | Waiting for a Twi speaker |
| `sell.savedOffline` | Saved on this phone · sends when online | Wɔakora wɔ fon yi so · ɛbɛkɔ berɛ a intanɛt wɔ hɔ | Waiting for a Twi speaker |
| `payment.cash` | Cash | Sika | Waiting for a Twi speaker |
| `payment.both` | Cash and MoMo | Sika ne MoMo | Waiting for a Twi speaker |

## FE7: selling (part B)

### Customers and credit

Any part of a sale on **Credit** or **Part-paid** needs a customer; for cash or MoMo a customer is optional. The customer is chosen (search by name or phone number) or **added without leaving the sale** (a name and an optional phone number). A new customer isn't saved on its own: it's saved **with the sale, in the same transaction, just before it**, so the server always has the customer before the sale names them.

**What a customer owes always comes from the server** (the phone never adds up a balance: associates don't even have everyone's sales). The phone shows the server's figure plus its own sales that haven't been sent yet, labelled **"Updating…"** until they are.

**Credit limit:** if the sale would take the customer over their limit, the screen says so in words ("This takes Esi to GH₵ 480.00, over the limit of GH₵ 300.00."). A **sales associate can't continue** on credit (they can sell for cash or MoMo, or call the manager); the **owner or a manager can**, and the server flags that sale "Over credit limit" for the owner.

### Sending the receipt

**Send receipt on WhatsApp** (and **Send by SMS**) opens the app with the receipt written out, in the **customer's language** (or the business's default language for a sale without a customer). With no saved number, the person types one; it's used for that message only. The person taps Send in WhatsApp themselves: the app never sends anything on its own.

### The sales list and an unfinished sale

**Sales** (on Sell) lists a day's sales (earlier days with the arrows): receipt number, time, how it was paid or "On credit", the customer, who recorded it, and "Not sent yet" until sent. A sales associate's phone only has their own sales, so that's all they see. Opening a sale shows its receipt, the customer and its **flags** in words (only the ones the server lets this person see), and Send receipt again. Still no edit or delete anywhere.

A sale being built is kept on the phone as you go, so if the app is closed in the middle, it's still there next time ("Your unfinished sale is still here.", with **Start again**). It's cleared when the sale is saved or cancelled, and it's never sent anywhere.

### Browser walk-through (FE7 part B)

Run on 23 Nov 2026 on the laptop at 390px, against the **local** backend only, as the owner and a sales associate:

| Check | Result |
|---|---|
| Credit without a customer is refused in words; a new customer is added in the sale and saved just **before** the sale (outbox: customer, then sale); the confirmation shows "On credit" and the customer (AC15) | Passed |
| The customer shows the server's figure (owes GH₵ 240.00), and with an unsent credit sale GH₵ 360.00 with "Updating…" (AC19) | Passed |
| Over the limit: the owner sees "This takes … to GH₵ 480.00, over the limit of GH₵ 300.00.", continues, and the sale later shows **"Over credit limit"** (AC16, AC25) | Passed |
| A **sales associate** over the limit is stopped: "… Sell for cash or MoMo instead, or call the manager." (AC16) | Passed |
| Part-paid: GH₵ 50.00 cash now, GH₵ 70.00 on credit (AC12) | Passed |
| Send receipt on WhatsApp opens to the customer's own number with the receipt (number, lines, total, paid, still owed); a sale without a customer asks for a number (AC21) | Passed |
| Sales list: each sale with number, time, "On credit", customer and who; details with the flags, no Edit or Delete (AC23–AC25) | Passed |
| A sales associate's list holds only their own sales (none, though the owner made several) (AC24) | Passed |
| An unfinished sale comes back after the app is closed; Start again clears it | Passed |
| The server accepted every sale and customer: nothing in "Needs attention" | Passed |
| Twi at 360px and 130% text: sales list, sale details | Passed |

**Notes from the run:** the first try failed from its very first step: the set-up product wasn't saved straight after signing in (a timing problem in my test script; the same steps saved it fine by hand), so nothing after it had anything to sell. The script now waits for the first sync and stops at once if the set-up fails. On the second try three checks failed because of the script (airplane mode switched on before the page had loaded; the wrong "Cash" button tapped; WhatsApp's own redirect not accepted) and passed once those were fixed, on the same registered phone (another full run would have gone over the 5-registrations-an-hour limit).

### FE7 Done when

| Item | Status |
|---|---|
| A regular cash sale in **under 15 seconds** from opening Sell to saved | About 5 seconds on the laptop. **On a low-cost Android phone: waiting for me** |
| A confirmed sale has no edit or delete option anywhere | Passed (no such button on any screen, and no code that could) |
| Two sales saved quickly have different receipt numbers | Passed (in the tests, two at the same instant; in the browser, one after the other) |
| The FE3.5 two-phone cases again, with sales | Passed on the laptop (below); **on real phones: waiting for me** |

### Twi to check (FE7 part B)

| Key | English | Draft Twi | Checked |
|---|---|---|---|
| `payment.credit` | Credit | Ɛka | Waiting for a Twi speaker |
| `payment.part` | Part-paid | Watua bi | Waiting for a Twi speaker |
| `sell.partHow` | How is the part paid now? | Ɔde dɛn na ɛretua deɛ ɛretua seesei? | Waiting for a Twi speaker |
| `sell.partNow` | Paid now | Deɛ wɔatua seesei | Waiting for a Twi speaker |
| `sell.restOnCredit` | {amount} on credit | {amount} yɛ ɛka | Waiting for a Twi speaker |
| `sell.onCredit` | On credit | Ɛka | Waiting for a Twi speaker |
| `sell.error.partMethod` | Choose how the part now is paid. | Paw ɔkwan a wɔde retua deɛ ɛretua seesei. | Waiting for a Twi speaker |
| `sell.error.partAmount` | Type an amount above 0 and less than the total. | Kyerɛw sika a ɛboro 0 na ɛsua ne nyinaa. | Waiting for a Twi speaker |
| `sell.error.needCustomer` | Choose a customer for the part on credit. | Paw adetɔfoɔ ma ɛka no. | Waiting for a Twi speaker |
| `sell.overLimit` | This takes {name} to {balance}, over the limit of {limit}. | Yei de {name} kɔ {balance}, ɛboro ne hyeɛ {limit} so. | Waiting for a Twi speaker |
| `sell.overLimitStop` | Sell for cash or MoMo instead, or call the manager. | Tɔn no sika anaa MoMo mmom, anaa frɛ ɔhwɛfoɔ no. | Waiting for a Twi speaker |
| `sell.customer.title` | Customer | Adetɔfoɔ | Waiting for a Twi speaker |
| `sell.customer.optional` | Customer (optional) | Adetɔfoɔ (ɛho nhia) | Waiting for a Twi speaker |
| `sell.customer.choose` | Choose a customer | Paw adetɔfoɔ | Waiting for a Twi speaker |
| `sell.customer.change` | Change customer | Sesa adetɔfoɔ | Waiting for a Twi speaker |
| `sell.customer.find` | Find a customer | Hwehwɛ adetɔfoɔ | Waiting for a Twi speaker |
| `sell.customer.addNew` | Add a new customer | Fa adetɔfoɔ foforɔ ka ho | Waiting for a Twi speaker |
| `sell.customer.name` | Customer name | Adetɔfoɔ din | Waiting for a Twi speaker |
| `sell.customer.phone` | Phone number | Fon nɔma | Waiting for a Twi speaker |
| `sell.customer.useNew` | Use this customer | Fa adetɔfoɔ yi | Waiting for a Twi speaker |
| `sell.customer.nameError` | Enter a name (up to 80 letters). | Kyerɛw din (nkyerɛwdeɛ 80 anaa nea ɛsua). | Waiting for a Twi speaker |
| `sell.customer.owes` | Owes {amount} | Ɔde {amount} ka | Waiting for a Twi speaker |
| `sell.customer.inCredit` | In credit {amount} | Ɔwɔ {amount} wɔ ne so | Waiting for a Twi speaker |
| `sell.customer.updating` | Updating… | Ɛresesa… | Waiting for a Twi speaker |
| `sell.customer.none` | No customer found. | Yɛanhunu adetɔfoɔ biara. | Waiting for a Twi speaker |
| `sell.customer.new` | New: not sent yet | Foforɔ: wɔmmɛmanee | Waiting for a Twi speaker |
| `sell.customer.forName` | Customer: {name} | Adetɔfoɔ: {name} | Waiting for a Twi speaker |
| `sell.sendWhatsApp` | Send receipt on WhatsApp | Fa krataa no fa WhatsApp so | Waiting for a Twi speaker |
| `sell.sendSms` | Send by SMS | Fa SMS so | Waiting for a Twi speaker |
| `sell.whichNumber` | Which number? | Nɔma bɛn? | Waiting for a Twi speaker |
| `sell.openToSend` | Open to send | Bue na fa kɔ | Waiting for a Twi speaker |
| `sell.numberHint` | For example 024 123 4567. It isn't saved. | Sɛ nhwɛsoɔ 024 123 4567. Wɔnkora so. | Waiting for a Twi speaker |
| `sell.startAgain` | Start again | Fi ase bio | Waiting for a Twi speaker |
| `sell.restored` | Your unfinished sale is still here. | Adetɔn a wonwieeɛ no da so wɔ ha. | Waiting for a Twi speaker |
| `receipt.number` | Receipt {receipt} | Krataa {receipt} | Waiting for a Twi speaker |
| `receipt.total` | Total: {amount} | Ne nyinaa: {amount} | Waiting for a Twi speaker |
| `receipt.paid` | Paid ({method}): {amount} | Wɔatua ({method}): {amount} | Waiting for a Twi speaker |
| `receipt.owed` | Still owed: {amount} | Ɛka a aka: {amount} | Waiting for a Twi speaker |
| `sales.title` | Sales | Adetɔn | Waiting for a Twi speaker |
| `sales.today` | Today | Ɛnnɛ | Waiting for a Twi speaker |
| `sales.dayBefore` | Day before | Ɛda a atwam | Waiting for a Twi speaker |
| `sales.dayAfter` | Day after | Ɛda a ɛdi hɔ | Waiting for a Twi speaker |
| `sales.count.one` | {count} sale | Adetɔn {count} | Waiting for a Twi speaker |
| `sales.count.other` | {count} sales | Adetɔn {count} | Waiting for a Twi speaker |
| `sales.none` | No sales on this day. | Adetɔn biara nni saa da yi. | Waiting for a Twi speaker |
| `sales.onCredit` | On credit | Ɛka | Waiting for a Twi speaker |
| `sales.details` | Sale | Adetɔn | Waiting for a Twi speaker |
| `sale.flag.belowZeroOnArrival` | Stock was below zero when this arrived | Na nneɛma no akɔ ase sene hwee berɛ a yei baeɛ | Waiting for a Twi speaker |
| `sale.flag.clockSkew` | The phone's clock looked wrong | Na ɛte sɛ fon no dɔn nyɛ pɛ | Waiting for a Twi speaker |
| `sale.flag.overCreditLimit` | Over credit limit | Ɛboro ɛka hyeɛ so | Waiting for a Twi speaker |
| `sale.flag.afterDayClose` | Arrived after the day was closed | Ɛbaa wɔ da no to mu akyi | Waiting for a Twi speaker |
| `sale.flag.belowCost` | Sold below cost | Wɔtɔn no tɔ-boɔ ase | Waiting for a Twi speaker |
| `sale.flag.olderPrice` | Older price used | Wɔde boɔ dada no dii dwuma | Waiting for a Twi speaker |
| `sale.flag.roundedLine` | A half-yard price was rounded | Wɔbɔɔ yaad fa boɔ no mu | Waiting for a Twi speaker |
| `sale.flag.methodDisabled` | Paid with a method that was switched off | Wɔtuaa no ɔkwan a wɔato mu so | Waiting for a Twi speaker |
| `op.sale.create` | Sale | Adetɔn | Waiting for a Twi speaker |
| `op.sale.create.which` | Sale {receipt}, {amount} | Adetɔn {receipt}, {amount} | Waiting for a Twi speaker |
| `op.customer.upsert` | Customer | Adetɔfoɔ | Waiting for a Twi speaker |
| `op.stockCount.create` | Stock count | Nneɛma akontaa | Waiting for a Twi speaker |
| `errors.code.RECEIPT_NUMBER_TAKEN` | This receipt number was already used. | Wɔde krataa nɔma yi adi dwuma dada. | Waiting for a Twi speaker |
| `errors.code.SALE_TOTALS_MISMATCH` | The sale's totals didn't match the server's. | Adetɔn no nyinaa ne server no deɛ ansɛ. | Waiting for a Twi speaker |
| `errors.code.UNKNOWN_PRICE_VERSION` | The price it used never reached the server. Fix the price change first. | Boɔ a ɛde dii dwuma no anduru server no so. Siesie boɔ nsakraeɛ no kane. | Waiting for a Twi speaker |

### FE3.5 again, with sales (23 Nov 2026)

CLAUDE.md asks for the two-phone cases to be repeated after FE7. Rehearsed on the laptop with two Chrome profiles as two **owner** phones (A and B), against the **local** backend only, with an item that had 2 pieces in stock:

| Case | Result |
|---|---|
| Both phones in airplane mode; A sells 1 and B sells 2 of the same 2 pieces; then both reconnect. **Every sale is on both phones exactly once** (receipt numbers from two different phone codes), stock is **−1 on both**, "Check the shelf" lists the item, and the sale that arrived last is flagged "Stock was below zero when this arrived" | Passed |
| A makes 3 sales offline; the network is cut while they're being sent; then reconnected. **Nothing lost or doubled**: the same 6 sales on both phones, A's outbox empty | Passed |
| The app is closed at the very moment a sale is confirmed. The sale is **whole or not there at all** (here: not there), never a sale without its stock movement or its outbox operation; everything else is sent afterwards | Passed |
| Nothing went to "Needs attention" on either phone: the server accepted every sale | Passed |

**Notes from the run:** the first two tries reported failures because my test script's "sync now" never actually ran (a mistake in the script made the browser refuse it); the phones still came together a little later through the app's own automatic sync (checked: the same 6 sales on both, stock agreeing). With the script fixed, every case passed within the run. The app-update case wasn't repeated: FE7 didn't change the phone's database version, and it passed in FE3.5.

### Checks for two real phones (after FE7)

1. **Before you start:** both phones signed in as the owner of the test shop, both synced; an item with **2** in stock.
2. Both phones in **airplane mode**. Phone 1 sells 1, phone 2 sells 2 of that item.
3. Turn airplane mode off on both and wait for **"All sent"** on both (pull down or open Sync status → Sync now if needed).
4. On **both** phones: **Sell → Sales** shows the same three sales, once each; the item shows **"Below zero: check the shelf"**; **Stock → Check the shelf** lists it.
5. On one phone, make 3 sales offline, turn airplane mode **off and straight back on** while it says "Sending…", then off again: the same sales on both phones, none twice.
6. Write the results here (passed, or what you saw).

## FE8: customers and debts (part A)

FE8 is built in two halves (decided 25 Nov 2026). **Part A**: storing the server's new debt records, customers (list, add, edit, page), balances, and repayments with their receipts and corrections. **Part B**: Who owes, the customer's full history, write-offs, debts brought forward, Remind today and pausing reminders, and Send balance.

### First: never stop pulling

Before FE8 the phone didn't know the server's `repayment`, `debtWriteOff`, `openingDebt` and `reminder` rows, so the moment anyone recorded a repayment, every phone in that shop would have stopped pulling ("Update the app"). The phone now stores all four (the local database's **version 5** adds tables for write-offs and reminders; nothing else changes, and nothing waiting to be sent is touched).

### Balances: always the server's, plus this phone's unsent records

The phone **never adds up a balance**. It shows the server's figure for each customer, with this phone's own records that haven't been sent yet laid on top (a credit sale adds, a repayment takes off, a reversal undoes its original), labelled **"Updating…"** until they're sent. "Owes GH₵ 120.00" and "In credit GH₵ 30.00" ("The shop owes Ama GH₵ 30.00.") are always in words.

### Repayments

Anyone can record a repayment: an amount (**Pays everything** fills in what's owed), Cash or MoMo (only the methods the business uses), and an optional note such as a MoMo reference. The confirmation uses the customer's **name**, never "she": "Ama pays GH₵ 50.00 by MoMo. Ama will then owe GH₵ 70.00."

**More than owed is never blocked** (decided 25 Nov 2026): two phones might each take money offline, and refusing money that was really received would make the cash count wrong. The confirmation warns ("This phone shows Ama owes GH₵ 120.00. Record GH₵ 150.00 anyway? The extra GH₵ 30.00 becomes credit."), and once confirmed it's saved; the server saves it too and marks it **"More than was owed"** for the owner and managers.

A repayment is **permanent** and gets a receipt number from the **same counter as sales** (K7M-0042, K7M-0043…), taken in the same transaction as the repayment. **Send receipt** opens WhatsApp or SMS with the receipt in the **customer's** language.

**A wrong repayment** is never edited: the owner or a manager **reverses** it in full with a reason (its own receipt number, "Reversal of K7M-0043"), the original stays visible marked **"Corrected"** with the reason, and the app offers **Record the right amount**. A reversal can't itself be reversed, and nothing can be reversed twice.

### Customers

Anyone can add a customer: a name, an optional phone number (checked: "Enter a valid mobile number…"), and **their language** for receipts and messages. If another customer already has that number: "Ama Mensah already has this number." with **Open Ama Mensah** or **Save anyway** (families share phones); the server checks too and its warning shows on the page. Only the owner and managers can edit; only the **owner** sets the credit limit ("No limit" or an amount); a customer can be hidden only when nothing is owed either way.

### Browser walk-through (FE8 part A)

Run on 29 Nov 2026 on the laptop at 390px, against the **local** backend only, as the owner and a sales associate:

| Check | Result |
|---|---|
| Add a customer from the Customers tab: name, a wrong number refused, their language (Twi); saved at once (AC1, AC2) | Passed |
| The same number again: "… already has this number." with Open and Save anyway; Save anyway saves (AC3) | Passed |
| A repayment: "Abena pays GH₵ 50.00 by MoMo. Abena will then owe GH₵ 70.00."; a receipt number from the shared counter; the WhatsApp receipt in **Twi** (the customer's language): "Wɔatua GH₵ 50.00 wɔ MoMo so / Ɛka a aka: GH₵ 70.00" (AC11, AC14) | Passed |
| Pays everything fills GH₵ 70.00; GH₵ 100.00 **warns** with the exact wording and saves; the customer is in credit ("The shop owes … GH₵ 30.00.") and the repayment shows "More than was owed" (AC12, AC24, AC25) | Passed |
| Reverse the wrong repayment: reason, "Corrected" with the reason, no Reverse on it or on the reversal, owes GH₵ 70.00 again, "Record the right amount" offered (AC16) | Passed |
| The owner sets a credit limit (GH₵ 500.00, accepted by the server); a customer who owes can't be hidden (AC6, AC9) | Passed after a fix (below) |
| **Airplane mode:** a repayment saved at once, the balance GH₵ 50.00 with "Updating…", then sent (AC7, AC19) | Passed |
| A sales associate sees the balance, records a repayment, has no Edit or Reverse; the edit address goes back to Customers (AC5, AC16, AC19) | Passed |
| Nothing in "Needs attention": the server accepted every customer, repayment and edit | Passed |
| Twi at 360px and 130% text: Customers, a customer, Record a repayment, Edit | Passed |

**Bug found and fixed:** editing anything about a customer who **shares a phone number** with another customer (a family member, already accepted with "Save anyway") showed the "already has this number" warning again and didn't save. The warning now appears only when adding a customer or **changing** their number; after the fix the owner's credit-limit change saved and the server accepted it.

### Twi to check (FE8 part A)

| Key | English | Draft Twi | Checked |
|---|---|---|---|
| `customers.add` | Add customer | Fa adetɔfoɔ ka ho | Waiting for a Twi speaker |
| `customers.edit` | Edit customer | Sesa adetɔfoɔ | Waiting for a Twi speaker |
| `customers.open` | Open {name} | Bue {name} | Waiting for a Twi speaker |
| `customers.saveAnyway` | Save anyway | Kora so ara | Waiting for a Twi speaker |
| `customers.samePhone` | {name} already has this number. | {name} wɔ nɔma yi dada. | Waiting for a Twi speaker |
| `customers.serverSamePhone` | Another customer has the same phone number. Check it's not the same person. | Adetɔfoɔ foforɔ wɔ fon nɔma koro no ara. Hwɛ sɛ ɛnyɛ onipa koro no ara. | Waiting for a Twi speaker |
| `customers.language` | Their language | Ne kasa | Waiting for a Twi speaker |
| `customers.languageHint` | Receipts and messages to this customer use this language. | Krataa ne nkra a wɔde kɔma adetɔfoɔ yi de saa kasa yi. | Waiting for a Twi speaker |
| `customers.limit` | Credit limit | Ɛka hyeɛ | Waiting for a Twi speaker |
| `customers.noLimit` | No limit | Hyeɛ biara nni hɔ | Waiting for a Twi speaker |
| `customers.limitField` | Limit | Hyeɛ | Waiting for a Twi speaker |
| `customers.limitNone` | No credit limit | Ɛka hyeɛ biara nni hɔ | Waiting for a Twi speaker |
| `customers.limitIs` | Limit {amount} | Hyeɛ {amount} | Waiting for a Twi speaker |
| `customers.hide` | Hide this customer from lists | Fa adetɔfoɔ yi sie fi nhyehyɛeɛ mu | Waiting for a Twi speaker |
| `customers.hidden` | Hidden | Wɔde asie | Waiting for a Twi speaker |
| `customers.shopOwes` | The shop owes {name} {amount}. | Sotɔɔ no de {name} {amount} ka. | Waiting for a Twi speaker |
| `customers.error.owes` | {name} still owes {amount}, so can't be hidden. | {name} da so de {amount} ka, enti wontumi mfa no nsie. | Waiting for a Twi speaker |
| `customers.error.inCredit` | The shop still owes {name} {amount}, so they can't be hidden. | Sotɔɔ no da so de {name} {amount} ka, enti wontumi mfa no nsie. | Waiting for a Twi speaker |
| `repay.record` | Record a repayment | Kyerɛw ɛka a wɔatua | Waiting for a Twi speaker |
| `repay.recordRight` | Record the right amount | Kyerɛw sika a ɛyɛ pɛ no | Waiting for a Twi speaker |
| `repay.title` | Repayment | Ɛka tua | Waiting for a Twi speaker |
| `repay.list` | Repayments | Ɛka a wɔatua | Waiting for a Twi speaker |
| `repay.none` | No repayments on this phone yet. | Ɛka tua biara nni fon yi so. | Waiting for a Twi speaker |
| `repay.reversalOf` | Reversal of {receipt} | {receipt} a wɔatwa mu | Waiting for a Twi speaker |
| `repay.reason` | Reason: {reason} | Deɛ enti: {reason} | Waiting for a Twi speaker |
| `repay.flag.overpaid` | More than was owed: the customer is in credit | Ɛboro ɛka no so: adetɔfoɔ no wɔ sika wɔ sotɔɔ no so | Waiting for a Twi speaker |
| `repay.corrected` | Corrected | Wɔasiesie | Waiting for a Twi speaker |
| `repay.reverse` | Reverse | Twa mu | Waiting for a Twi speaker |
| `repay.reverse.note` | The original stays visible, marked "Corrected". | Nea edi kan no bɛda adi, na wɔakyerɛw so "Wɔasiesie". | Waiting for a Twi speaker |
| `repay.reverse.confirm` | Cancel the whole repayment {receipt} of {amount} from {name}? You can then record the right amount. | Twa ɛka tua {receipt} a ɛyɛ {amount} a {name} tuaeɛ no nyinaa mu? Afei wobɛtumi akyerɛw sika a ɛyɛ pɛ no. | Waiting for a Twi speaker |
| `repay.reverse.reasonLabel` | Why? | Adɛn? | Waiting for a Twi speaker |
| `repay.reverse.reasonError` | Write why (up to 200 letters). | Kyerɛw deɛ enti (nkyerɛwdeɛ 200 anaa nea ɛsua). | Waiting for a Twi speaker |
| `repay.reverse.done` | Reversal {receipt} saved: {original} is cancelled. | Wɔakora {receipt}: wɔatwa {original} mu. | Waiting for a Twi speaker |
| `repay.owesNow` | {name} owes {amount}. | {name} de {amount} ka. | Waiting for a Twi speaker |
| `repay.owesNothing` | {name} owes nothing. | {name} nni ɛka biara. | Waiting for a Twi speaker |
| `repay.amount` | Amount paid | Sika a wɔatua | Waiting for a Twi speaker |
| `repay.everything` | Pays everything | Ɔtua ne nyinaa | Waiting for a Twi speaker |
| `repay.noteHint` | Optional, for example a MoMo reference. | Ɛho nhia, sɛ nhwɛsoɔ MoMo nɔma. | Waiting for a Twi speaker |
| `repay.error.amount` | Enter an amount above 0. | Kyerɛw sika a ɛboro 0. | Waiting for a Twi speaker |
| `repay.confirmTitle` | Confirm the repayment | Si ɛka tua no so dua | Waiting for a Twi speaker |
| `repay.confirm` | Confirm repayment | Si so dua | Waiting for a Twi speaker |
| `repay.permanent` | A confirmed repayment can't be changed. | Wontumi nsesa ɛka tua a wɔasi so dua. | Waiting for a Twi speaker |
| `repay.over` | This phone shows {name} owes {owes}. Record {amount} anyway? The extra {extra} becomes credit. | Fon yi kyerɛ sɛ {name} de {owes} ka. Wobɛkyerɛw {amount} ara? Nea ɛboro so {extra} no bɛyɛ sika wɔ ne so. | Waiting for a Twi speaker |
| `repay.confirmLine` | {name} pays {amount} by {method}. | {name} tua {amount} wɔ {method} so. | Waiting for a Twi speaker |
| `repay.willOwe` | {name} will then owe {amount}. | Afei {name} de {amount} bɛka. | Waiting for a Twi speaker |
| `repay.willBeInCredit` | {name} will then be in credit {amount}. | Afei {name} bɛwɔ {amount} wɔ sotɔɔ no so. | Waiting for a Twi speaker |
| `repay.willOweNothing` | {name} will then owe nothing. | Afei {name} nni ɛka biara. | Waiting for a Twi speaker |
| `repay.saved` | Repayment saved: {receipt} | Wɔakora ɛka tua no: {receipt} | Waiting for a Twi speaker |
| `repay.done` | Done | Ɛwie | Waiting for a Twi speaker |
| `repay.receipt.reversal` | Reversal of {receipt} | {receipt} a wɔatwa mu | Waiting for a Twi speaker |
| `repay.receipt.paid` | Paid {amount} by {method} | Wɔatua {amount} wɔ {method} so | Waiting for a Twi speaker |
| `repay.receipt.owes` | Still owed: {amount} | Ɛka a aka: {amount} | Waiting for a Twi speaker |
| `repay.receipt.inCredit` | In credit: {amount} | Sika wɔ sotɔɔ no so: {amount} | Waiting for a Twi speaker |
| `repay.receipt.paidInFull` | Paid in full. Thank you! | Wɔatua ne nyinaa. Meda wo ase! | Waiting for a Twi speaker |
| `op.repayment.create` | Repayment | Ɛka tua | Waiting for a Twi speaker |
| `errors.code.ALREADY_REVERSED` | This was already reversed. | Wɔatwa yei mu dada. | Waiting for a Twi speaker |
| `errors.code.CANNOT_REVERSE_A_REVERSAL` | A reversal can't be reversed. Record the original again instead. | Wontumi ntwa nea wɔatwa mu no mu bio. Kyerɛw nea edi kan no bio mmom. | Waiting for a Twi speaker |
| `errors.code.CUSTOMER_OWES` | This customer owes (or is owed) money, so can't be hidden. | Adetɔfoɔ yi de ka (anaa ɔwɔ sika wɔ ha), enti wontumi mfa no nsie. | Waiting for a Twi speaker |

## FE8: customers and debts (part B)

### Remind today, built on the phone

**Remind today** (owner and managers) lists every customer who owes, whose oldest debt is **at least 7 days old**, who **hasn't had a reminder in the last 7 days**, and who isn't paused, oldest debt first, with "Owed for 40 days" and "Reminder sent 3 days ago". It's worked out **on the phone**, from what it pulled, with **api.md's reminder rule**, so it works offline; the app's copy is tested against the **same shared examples** the server uses (read from `docs/api.md`): days are counted as **business dates in the shop's time zone**, never 24-hour periods, so 23:50 on the 11th to 00:10 on the 18th is 7 days.

Tapping **WhatsApp** or **SMS** first **records that Send was tapped** (on the phone at once, offline too, so the customer leaves the list straight away and every owner's and manager's phone shows "Reminder sent today" after syncing), then opens a polite reminder in the **customer's language**. The app can't know whether it was delivered; it never sends anything by itself. A customer with **no number** shows "No number" with **Add a number** (or a number can be typed for that one message).

**Pause reminders until** a date (for an agreed payment plan) keeps a customer off the list until that date ("Reminders paused until 5 Dec"); **End pause** stops it early. It never changes what they owe.

### Who owes, history, and the notebook

- **Who owes** (owner and managers): the total owed, then every customer who owes, by **Most owed** or **Owed longest**, with "12 days", "Over limit" and "30+ days" in words, and the customers **in credit** underneath. Sales associates never see it.
- **History**: for the owner and managers it comes from the **server**, newest first, with the **balance after each entry** (only the server can work those out), so it needs internet ("History needs internet" offline, with the balance the phone has). A sales associate sees **"Your sales with this customer"**: only their own sales and repayments, from their own phone ("Sales by others aren't shown here.").
- **Owed before Tabova** (a debt brought forward, owner and managers): an amount, the day it started (never in the future) and a note. It counts in what's owed, Who owes, the debt's age and reminders, but **never** in a day's sales or profit. **Add debts from your notebook** on the Customers tab (until the shop has added some) lets you pick or add the customer and then **Save and add another**, for the first days with the app.
- **Write off** (the owner only): an amount (no more than owed), a reason (Moved away, Died, Disputed, or Other with a note), a confirmation. It's permanent and counts as a loss.
- **Reversals** work the same everywhere (Decision 4-9): the whole record is cancelled with a reason, the original stays visible marked **"Corrected"** or **"Reversed"**, and the right one is recorded as a new record. Debts brought forward: owner and managers; write-offs: owner only; never twice, never a reversal.
- **Send balance** (everyone): what the customer owes (or is owed) in their language. For a sales associate it is **not** a reminder and is never recorded as one; the owner's and managers' button on the customer page is **Send reminder** and is recorded.

### Browser walk-through (FE8 part B)

Run on 29 Nov 2026 on the laptop at 390px, against the **local** backend only, on the owner's and the sales associate's phones from part A:

| Check | Result |
|---|---|
| Debts from the notebook: a new customer added in the same step, a future date refused, a confirmation, "Added GH₵ 300.00 for …", ready for the next one (AC27) | Passed |
| **Remind today is built on the phone and is the same list as the server's own** (`GET /api/reports/reminders`); a notebook debt counts from its date: "Owed for 40 days" (Epic 5 AC1, AC5) | Passed |
| Tapping Send records the reminder first: the customer leaves the list at once; their page says "Reminder sent today" (Epic 5 AC2, AC4) | Passed |
| Who owes: the total, Owed longest puts the 40-day debt first with "30+ days" (AC17, AC18) | Passed |
| History from the server with "Balance after"; offline "History needs internet" with the phone's balance (AC20) | Passed (second try: the script first reloaded the page while offline, which only the built app can do) |
| Write off: more than owed refused, Other needs a note; GH₵ 100.00 "Moved away" leaves GH₵ 200.00; reversing it brings back GH₵ 300.00, marked "Reversed" (AC22, AC23b) | Passed (the first check read a heading in capitals; redone) |
| Pause reminders until a date, then End pause (Epic 5 AC8) | Passed |
| Reverse a debt brought forward: "Corrected", and the customer owes nothing again (AC29) | Passed |
| A sales associate: "Send balance on WhatsApp" (no reminder recorded), no Who owes or Remind today, "Your sales with this customer" only (AC19, AC21; Epic 5 AC7) | Passed |
| Nothing in "Needs attention": the server accepted every record | Passed |
| Twi at 360px and 130% text: Customers, Who owes, Remind today, a customer, History, the notebook, Write off | Passed |

### FE8 Done when

| Item | Status |
|---|---|
| A repayment updates the balance immediately offline ("Updating…") | Passed (part A) |
| The receipt opens in WhatsApp ready to send | Passed (part A, in the customer's language) |

### Twi to check (FE8 part B)

| Key | English | Draft Twi | Checked |
|---|---|---|---|
| `owes.title` | Who owes | Hwan na ɔde ka | Waiting for a Twi speaker |
| `owes.row` | Who owes: {amount} | Hwan na ɔde ka: {amount} | Waiting for a Twi speaker |
| `owes.total.one` | {count} customer owes | Adetɔfoɔ {count} de ka | Waiting for a Twi speaker |
| `owes.total.other` | {count} customers owe | Adetɔfoɔ {count} de ka | Waiting for a Twi speaker |
| `owes.sort` | Sort | Hyehyɛ | Waiting for a Twi speaker |
| `owes.sort.most` | Most owed | Ɛka kɛseɛ | Waiting for a Twi speaker |
| `owes.sort.longest` | Owed longest | Ɛka a akyɛ | Waiting for a Twi speaker |
| `owes.days.one` | {count} day | Da {count} | Waiting for a Twi speaker |
| `owes.days.other` | {count} days | Nna {count} | Waiting for a Twi speaker |
| `owes.overLimit` | Over limit | Aboro hyeɛ so | Waiting for a Twi speaker |
| `owes.thirtyPlus` | 30+ days | Nna 30+ | Waiting for a Twi speaker |
| `owes.none` | Nobody owes anything. | Obiara nni ɛka. | Waiting for a Twi speaker |
| `owes.inCredit` | In credit (the shop owes them) | Wɔwɔ sika wɔ ha (sotɔɔ no de wɔn ka) | Waiting for a Twi speaker |
| `remind.title` | Remind today | Kae wɔn ɛnnɛ | Waiting for a Twi speaker |
| `remind.row.one` | {count} customer to remind today | Adetɔfoɔ {count} a ɛsɛ sɛ wokae no ɛnnɛ | Waiting for a Twi speaker |
| `remind.row.other` | {count} customers to remind today | Adetɔfoɔ {count} a ɛsɛ sɛ wokae wɔn ɛnnɛ | Waiting for a Twi speaker |
| `remind.hint` | Customers who have owed for a week or more and haven't had a reminder this week. WhatsApp or SMS opens a polite reminder in their language; you tap Send. | Adetɔfoɔ a wɔde ka nnawɔtwe biako anaa nea ɛboro so na wɔnkae wɔn nnawɔtwe yi. WhatsApp anaa SMS bue nkaeɛ a obu nipa wɔ wɔn kasa mu; wo na wobɔ Send. | Waiting for a Twi speaker |
| `remind.none` | Nobody to remind today. | Obiara nni hɔ a ɛsɛ sɛ wokae no ɛnnɛ. | Waiting for a Twi speaker |
| `remind.owedFor.one` | Owed for {count} day | Wɔde ka da {count} | Waiting for a Twi speaker |
| `remind.owedFor.other` | Owed for {count} days | Wɔde ka nna {count} | Waiting for a Twi speaker |
| `remind.sentToday` | Reminder sent today | Wɔde nkaeɛ kɔeɛ ɛnnɛ | Waiting for a Twi speaker |
| `remind.sentDaysAgo.one` | Reminder sent {count} day ago | Wɔde nkaeɛ kɔeɛ da {count} a atwam | Waiting for a Twi speaker |
| `remind.sentDaysAgo.other` | Reminder sent {count} days ago | Wɔde nkaeɛ kɔeɛ nna {count} a atwam | Waiting for a Twi speaker |
| `remind.noNumber` | No number | Nɔma biara nni hɔ | Waiting for a Twi speaker |
| `remind.addNumber` | Add a number | Fa nɔma ka ho | Waiting for a Twi speaker |
| `remind.whatsApp` | Remind on WhatsApp | Kae no wɔ WhatsApp so | Waiting for a Twi speaker |
| `remind.sms` | Remind by SMS | Kae no wɔ SMS so | Waiting for a Twi speaker |
| `customers.sendReminder` | Send reminder on WhatsApp | Fa nkaeɛ kɔ WhatsApp so | Waiting for a Twi speaker |
| `customers.sendBalance` | Send balance on WhatsApp | Fa ɛka dodoɔ kɔ WhatsApp so | Waiting for a Twi speaker |
| `customers.oldestUnpaid.one` | Oldest unpaid: {count} day | Ɛka a akyɛ paa: da {count} | Waiting for a Twi speaker |
| `customers.oldestUnpaid.other` | Oldest unpaid: {count} days | Ɛka a akyɛ paa: nna {count} | Waiting for a Twi speaker |
| `customers.pausedUntil` | Reminders paused until {date} | Wɔagyae nkaeɛ kɔsi {date} | Waiting for a Twi speaker |
| `customers.pause` | Pause reminders | Gyae nkaeɛ kakra | Waiting for a Twi speaker |
| `customers.endPause` | End pause | Fi nkaeɛ ase bio | Waiting for a Twi speaker |
| `customers.pauseUntil` | Pause until | Gyae kɔsi | Waiting for a Twi speaker |
| `customers.pauseHint` | They won't be on Remind today until this date. What they owe doesn't change. | Wɔrenka Kae wɔn ɛnnɛ ho kɔsi saa da yi. Ɛka a wɔde no nsesa. | Waiting for a Twi speaker |
| `customers.pauseError` | Choose a date after today. | Paw da a ɛwɔ ɛnnɛ akyi. | Waiting for a Twi speaker |
| `history.title` | History | Abakɔsɛm | Waiting for a Twi speaker |
| `history.yours` | Your sales with this customer | Wo adetɔn a wo ne adetɔfoɔ yi yɛeɛ | Waiting for a Twi speaker |
| `history.yoursShort` | Your sales | Wo adetɔn | Waiting for a Twi speaker |
| `history.othersHidden` | Sales by others aren't shown here. | Wɔnkyerɛ afoforɔ adetɔn wɔ ha. | Waiting for a Twi speaker |
| `history.needsInternet` | History needs internet. The balance above is what this phone has. | Abakɔsɛm hia intanɛt. Ɛka a ɛwɔ soro no yɛ deɛ fon yi wɔ. | Waiting for a Twi speaker |
| `history.none` | Nothing yet. | Biribiara nni hɔ. | Waiting for a Twi speaker |
| `history.type.sale` | Sale | Adetɔn | Waiting for a Twi speaker |
| `history.type.repayment` | Repayment | Ɛka tua | Waiting for a Twi speaker |
| `history.type.repayment_reversal` | Repayment corrected | Wɔasiesie ɛka tua | Waiting for a Twi speaker |
| `history.type.write_off` | Debt written off | Wɔapepa ɛka | Waiting for a Twi speaker |
| `history.type.write_off_reversal` | Write-off reversed | Wɔatwa ɛka pepa no mu | Waiting for a Twi speaker |
| `history.type.opening_debt` | Debt brought forward | Ɛka a efiri nwoma mu | Waiting for a Twi speaker |
| `history.type.opening_debt_reversal` | Debt brought forward corrected | Wɔasiesie ɛka a efiri nwoma mu | Waiting for a Twi speaker |
| `history.onCredit` | {amount} on credit | {amount} yɛ ɛka | Waiting for a Twi speaker |
| `history.cancels` | Cancels {receipt} | Ɛtwa {receipt} mu | Waiting for a Twi speaker |
| `history.reversed` | Reversed | Wɔatwa mu | Waiting for a Twi speaker |
| `history.balanceAfter` | Balance after: {amount} | Ɛka a aka akyi: {amount} | Waiting for a Twi speaker |
| `owedBefore.title` | Owed before {app} | Ɛka a ɛdi {app} kan | Waiting for a Twi speaker |
| `owedBefore.notebookTitle` | Debts from your notebook | Ɛka a ɛwɔ wo nwoma mu | Waiting for a Twi speaker |
| `owedBefore.notebookRow` | Add debts from your notebook | Fa ɛka a ɛwɔ wo nwoma mu ka ho | Waiting for a Twi speaker |
| `owedBefore.hint` | What a customer already owed in your notebook. It counts in what they owe and in reminders, never in a day's sales. | Ɛka a adetɔfoɔ de dada wɔ wo nwoma mu. Ɛka ho wɔ ɛka a ɔde ne nkaeɛ mu, nanso ɛnka da biara adetɔn ho da. | Waiting for a Twi speaker |
| `owedBefore.amount` | Amount owed | Ɛka dodoɔ | Waiting for a Twi speaker |
| `owedBefore.since` | Owed since | Ɔde ka fi | Waiting for a Twi speaker |
| `owedBefore.sinceHint` | The day the debt started (today or earlier). | Da a ɛka no firii ase (ɛnnɛ anaa kane). | Waiting for a Twi speaker |
| `owedBefore.error.customer` | Choose a customer. | Paw adetɔfoɔ. | Waiting for a Twi speaker |
| `owedBefore.error.date` | Choose the date the debt started. | Paw da a ɛka no firii ase. | Waiting for a Twi speaker |
| `owedBefore.error.future` | The date can't be in the future. | Da no ntumi nnyɛ daakye. | Waiting for a Twi speaker |
| `owedBefore.saveAndNext` | Save and add another | Kora na fa foforɔ ka ho | Waiting for a Twi speaker |
| `owedBefore.confirmTitle` | Add this debt? | Fa saa ɛka yi ka ho? | Waiting for a Twi speaker |
| `owedBefore.confirm` | Add debt | Fa ɛka ka ho | Waiting for a Twi speaker |
| `owedBefore.permanent` | It can't be changed later, only corrected. | Wontumi nsesa no akyiri yi, wobɛtumi asiesie no nko ara. | Waiting for a Twi speaker |
| `owedBefore.confirmLine` | Add {amount} that {name} owed since {since}? | Fa {amount} a {name} de ka fi {since} ka ho? | Waiting for a Twi speaker |
| `owedBefore.done` | Added {amount} for {name}. | Wɔde {amount} aka {name} ho. | Waiting for a Twi speaker |
| `writeOff.title` | Write off | Pepa ɛka | Waiting for a Twi speaker |
| `writeOff.amount` | Amount to write off | Ɛka dodoɔ a wobɛpepa | Waiting for a Twi speaker |
| `writeOff.all` | All of it | Ne nyinaa | Waiting for a Twi speaker |
| `writeOff.error.more` | {name} only owes {amount}. | {name} de {amount} pɛ na ɛka. | Waiting for a Twi speaker |
| `writeOff.reason.moved.label` | Moved away | Watu kɔ baabi foforɔ | Waiting for a Twi speaker |
| `writeOff.reason.died.label` | Died | Wawu | Waiting for a Twi speaker |
| `writeOff.reason.disputed.label` | Disputed | Ɔnnye nni | Waiting for a Twi speaker |
| `writeOff.reason.other.label` | Other | Foforɔ | Waiting for a Twi speaker |
| `writeOff.confirmTitle` | Write off this debt? | Pepa saa ɛka yi? | Waiting for a Twi speaker |
| `writeOff.permanent` | A write-off can't be changed, only reversed in full. | Wontumi nsesa ɛka pepa, wobɛtumi atwa ne nyinaa mu nko ara. | Waiting for a Twi speaker |
| `writeOff.confirmLine` | Write off {amount} that {name} owes: {reason}? | Pepa {amount} a {name} de ka: {reason}? | Waiting for a Twi speaker |
| `writeOff.listTitle` | Written off | Wɔapepa | Waiting for a Twi speaker |
| `debt.reversal` | Reversal | Ntwamu | Waiting for a Twi speaker |
| `debt.since` | Owed since {date} | Ɔde ka fi {date} | Waiting for a Twi speaker |
| `debt.reverseOpening` | Cancel the whole debt brought forward of {amount} for {name}? You can then add the right amount. | Twa ɛka {amount} a ɛfiri nwoma mu ma {name} no nyinaa mu? Afei wobɛtumi de dodoɔ a ɛyɛ pɛ no aka ho. | Waiting for a Twi speaker |
| `debt.reverseWriteOff` | Cancel the whole write-off of {amount} for {name}? They owe it again, and you can then write off the right amount. | Twa ɛka pepa {amount} a ɛyɛ {name} deɛ no nyinaa mu? Ɔbɛde ka no bio, na afei wobɛtumi apepa dodoɔ a ɛyɛ pɛ no. | Waiting for a Twi speaker |
| `message.reminder` | Hello {name}, this is {shop}. A friendly reminder that you owe {amount}, since {since}. Thank you. | Agoo {name}, yɛfiri {shop}. Yɛrekae wo sɛ wode {amount} ka fi {since}. Yɛda wo ase. | Waiting for a Twi speaker |
| `message.reminderNoDate` | Hello {name}, this is {shop}. A friendly reminder that you owe {amount}. Thank you. | Agoo {name}, yɛfiri {shop}. Yɛrekae wo sɛ wode {amount} ka. Yɛda wo ase. | Waiting for a Twi speaker |
| `message.balanceOwes` | Hello {name}, this is {shop}. Your balance with us is {amount}. | Agoo {name}, yɛfiri {shop}. Ɛka a wode yɛn yɛ {amount}. | Waiting for a Twi speaker |
| `message.balanceCredit` | Hello {name}, this is {shop}. We owe you {amount}; it will go towards your next purchase. | Agoo {name}, yɛfiri {shop}. Yɛde wo {amount} ka; ɛbɛkɔ w'adetɔ a ɛdi hɔ no ho. | Waiting for a Twi speaker |
| `message.balanceNothing` | Hello {name}, this is {shop}. You owe nothing. Thank you! | Agoo {name}, yɛfiri {shop}. Wonni ɛka biara. Yɛda wo ase! | Waiting for a Twi speaker |
| `op.debtWriteOff.create` | Write-off | Ɛka pepa | Waiting for a Twi speaker |
| `op.openingDebt.create` | Debt brought forward | Ɛka a efiri nwoma mu | Waiting for a Twi speaker |
| `op.reminder.record` | Reminder | Nkaeɛ | Waiting for a Twi speaker |

## FE9: returns and exchanges (part A: returns)

FE9 is built in two halves (decided 30 Nov 2026): **part A**, returns; **part B**, exchanges (and returning goods that went out in an exchange). First, as in FE8, the phone learned the server's new **`correction`** rows (local database **version 6**), so the first return in a shop doesn't stop every phone pulling.

### A return never changes the sale

A sale is permanent. A return is a **new record** (its own receipt number from the same counter as sales and repayments) that points to the exact lines of the original sale. The sale then shows **"Partly returned"**, **"Returned"** or **"Exchanged"**, with each correction beneath it. There's no reversal of a return either: a return made by mistake is put right with a new sale (the goods go out again).

### Choosing what comes back

From a sale's details (or **Sales → Find a receipt**): each line shows **what's left to return** (sold, minus everything the phone knows came back). More than that is **stopped** (decided 30 Nov 2026); if two phones both return the same item offline, the server saves both and flags the second **"More came back than was sold"** for the owner. Each item goes **Back in stock** or is **Damaged** (it comes back and is removed as damaged in the same step, so stock stays right and the loss shows). Its value starts at the price it was sold at and can be **lowered with a note, never raised**. A reason is required. A sale older than the return period (7 days unless the owner changed it) shows "This sale is 12 days old" before confirming, and the server flags it for the owner.

A sales associate can only return **their own** sales; anyone else's says **"Ask the manager"** (on their phone, any receipt number it doesn't have says so, because it only ever has their own sales).

### Settling the money

In this order (Decision 3-10), shown in words before confirming:

1. **Off what's still owed on this sale first**, automatically.
2. Then the rest, as the person chooses: **back in cash or MoMo** (no more than was paid for this sale), **kept as credit** for the customer's next purchase, or **no refund** (with a note).

The phone can only make its **best estimate** of what's still owed on one sale, because the server decides which sale each repayment paid off (decided 30 Nov 2026). That's safe: the server never refuses a return for it. If it already counts that debt as paid, the rest becomes credit for the customer; if too much money went back, it saves the return and flags **"Refund to check"** for the owner.

### Browser walk-through (FE9 part A)

| Check | Result |
|---|---|
| Find a receipt opens the sale; return 1 of 2 ("+" greyed out at 2); "GH₵ 120.00 back in Cash"; its own receipt number; Send receipt (asks which number for a sale without a customer) opens WhatsApp with "Return for …" | Passed (30 Nov 2026) |
| The original sale is unchanged and shows "Partly returned" with the return beneath it; stock went back up | Passed |
| A lower value needs a note; No refund needs a note; a damaged item comes back and is removed as damaged (stock unchanged); the sale then shows "Returned" | Passed |
| A credit sale's return comes off what the customer owes for it first, with no choice to make (owes GH₵ 120.00 after) | Passed |
| Airplane mode: a return is saved at once ("Saved on this phone · sends when online"), then sent | Passed (after a fix, below) |
| A sales associate: someone else's receipt says "Ask the manager"; a return the server refuses (FORBIDDEN) appears in "Needs attention" as "Return or exchange" (FE9 Done when) | Passed |
| The owner's phone: nothing in "Needs attention" | Passed |
| Twi at 360px with 130% text: sales list, sale, Return items, the return's page | Passed |

**Fixed during the walk-through:** a return's or exchange's page asked the database for its sale before the correction itself had loaded, which threw an error and left the page blank. It now waits for the correction first.

### Twi to check (FE9 part A)

| Key | English | Draft Twi | Checked |
|---|---|---|---|
| `ret.title` | Return items | San de nneɛma bra | Waiting for a Twi speaker |
| `ret.titleOne` | Return | Nneɛma a wɔde asan aba | Waiting for a Twi speaker |
| `ret.askManager` | This sale was made by someone else. Ask the manager. | Obi foforɔ na ɔtɔn yei. Bisa ɔhwɛfoɔ no. | Waiting for a Twi speaker |
| `ret.value` | Value coming back | Boɔ a ɛsan reba | Waiting for a Twi speaker |
| `ret.soldAt` | Sold at {price} each | Wɔtɔn baako biara {price} | Waiting for a Twi speaker |
| `ret.left` | {qty} of {sold} can still come back | {qty} wɔ {sold} mu da so betumi asan aba | Waiting for a Twi speaker |
| `ret.allBack` | All of it has come back. | Ne nyinaa asan aba. | Waiting for a Twi speaker |
| `ret.condition` | Where does it go? | Ɛkɔ he? | Waiting for a Twi speaker |
| `ret.condition.restock` | Back in stock | Ɛsan kɔ nneɛma mu | Waiting for a Twi speaker |
| `ret.condition.damaged` | Damaged | Asɛe | Waiting for a Twi speaker |
| `ret.price` | Value per item | Baako biara boɔ | Waiting for a Twi speaker |
| `ret.priceHint` | Leave empty for the price it was sold at ({price}). It can be lower, never higher. | Gyae no hunu na fa boɔ a wɔtɔn no ({price}). Ɛbɛtumi asua, nanso ɛrentumi nnɔɔso. | Waiting for a Twi speaker |
| `ret.priceNote` | Why is it lower? | Adɛn nti na ɛsua? | Waiting for a Twi speaker |
| `ret.error.nothing` | Choose what is coming back. | Paw deɛ ɛsan reba. | Waiting for a Twi speaker |
| `ret.error.higher` | It can be at most {amount} each. | Ɛrentumi nnɔɔso {amount} baako biara. | Waiting for a Twi speaker |
| `ret.error.noteLower` | Write why it is lower. | Kyerɛw deɛ enti a ɛsua. | Waiting for a Twi speaker |
| `ret.error.choose` | Choose how the rest is settled. | Paw ɔkwan a wɔbɛfa so atua nea aka no. | Waiting for a Twi speaker |
| `ret.error.noRefundNote` | Write why there is no refund. | Kyerɛw deɛ enti a wɔrensan mma sika. | Waiting for a Twi speaker |
| `ret.reason.wrong_size.label` | Wrong size | Kɛseɛ a ɛnyɛ pɛ | Waiting for a Twi speaker |
| `ret.reason.wrong_item.label` | Wrong item | Adeɛ a ɛnyɛ pɛ | Waiting for a Twi speaker |
| `ret.reason.faulty.label` | Faulty | Ɛwɔ mfomsoɔ | Waiting for a Twi speaker |
| `ret.reason.changed_mind.label` | Customer changed mind | Adetɔfoɔ asesa n'adwene | Waiting for a Twi speaker |
| `ret.reason.seller_mistake.label` | Seller's mistake | Adetɔnfoɔ mfomsoɔ | Waiting for a Twi speaker |
| `ret.reason.other.label` | Other | Foforɔ | Waiting for a Twi speaker |
| `ret.settle` | Settling it | Sika ho nhyehyɛeɛ | Waiting for a Twi speaker |
| `ret.offDebtFirst` | {amount} comes off what {name} owes for this sale first. | Wɔde {amount} bɛyi afi ɛka a {name} de wɔ saa adetɔn yi ho kane. | Waiting for a Twi speaker |
| `ret.restHow` | The rest ({amount}): | Nea aka ({amount}): | Waiting for a Twi speaker |
| `ret.choice.back` | Back in {method} | San ma wɔ {method} mu | Waiting for a Twi speaker |
| `ret.choice.credit` | Keep as credit | Kora sɛ sika wɔ ne so | Waiting for a Twi speaker |
| `ret.choice.none` | No refund | Wɔrensan mma sika | Waiting for a Twi speaker |
| `ret.capped` | Only {amount} was paid for this sale, so no more can go back; the rest is shown below. | Wɔtuaa {amount} pɛ wɔ saa adetɔn yi ho, enti wɔrentumi nsan mma nea ɛboro saa; nea aka no wɔ ase ha. | Waiting for a Twi speaker |
| `ret.split.debt` | {amount} off what {name} owes for this sale | {amount} afi ɛka a {name} de wɔ saa adetɔn yi ho | Waiting for a Twi speaker |
| `ret.split.back` | {amount} back in {method} | {amount} san ma wɔ {method} mu | Waiting for a Twi speaker |
| `ret.split.credit` | {amount} kept as credit for {name} | {amount} a wɔakora sɛ sika wɔ {name} so | Waiting for a Twi speaker |
| `ret.split.none` | {amount} not refunded | {amount} a wɔnsan mmaeɛ | Waiting for a Twi speaker |
| `ret.theCustomer` | the customer | adetɔfoɔ no | Waiting for a Twi speaker |
| `ret.confirmTitle` | Confirm the return | Si nneɛma a ɛsan reba no so dua | Waiting for a Twi speaker |
| `ret.confirm` | Confirm return | Si so dua | Waiting for a Twi speaker |
| `ret.permanent` | A confirmed return can't be changed. A mistake is fixed with a new sale. | Wontumi nsesa nneɛma a wɔasan de aba a wɔasi so dua. Mfomsoɔ deɛ, wɔde adetɔn foforɔ siesie. | Waiting for a Twi speaker |
| `ret.late.one` | This sale is {count} day old, past the return period. | Saa adetɔn yi adi da {count}, aboro berɛ a wɔde san de nneɛma ba no so. | Waiting for a Twi speaker |
| `ret.late.other` | This sale is {count} days old, past the return period. | Saa adetɔn yi adi nna {count}, aboro berɛ a wɔde san de nneɛma ba no so. | Waiting for a Twi speaker |
| `ret.saved` | Return saved: {receipt} | Wɔakora: {receipt} | Waiting for a Twi speaker |
| `ret.back` | {qty} × {name} back | {qty} × {name} asan aba | Waiting for a Twi speaker |
| `ret.corrections` | Returns and exchanges | Nneɛma a wɔasan de aba ne nsesa | Waiting for a Twi speaker |
| `ret.state.partly` | Partly returned | Wɔasan de bi aba | Waiting for a Twi speaker |
| `ret.state.returned` | Returned | Wɔasan de ne nyinaa aba | Waiting for a Twi speaker |
| `ret.state.exchanged` | Exchanged | Wɔasesa | Waiting for a Twi speaker |
| `ret.flag.overReturn` | More came back than was sold | Deɛ ɛsan baeɛ boro deɛ wɔtɔn so | Waiting for a Twi speaker |
| `ret.flag.refundCheck` | Refund to check | Sika a wɔsan de maeɛ a ɛsɛ sɛ wohwɛ | Waiting for a Twi speaker |
| `ret.flag.afterReturnPeriod` | After the return period | Ɛboro berɛ a wɔde san de nneɛma ba no so | Waiting for a Twi speaker |
| `ret.findReceipt` | Find a receipt | Hwehwɛ krataa | Waiting for a Twi speaker |
| `ret.find` | Find | Hwehwɛ | Waiting for a Twi speaker |
| `ret.notFound` | No sale {receipt} on this phone. | Adetɔn {receipt} nni fon yi so. | Waiting for a Twi speaker |
| `ret.receipt.of` | Return for {receipt} | Nneɛma a wɔasan de aba ma {receipt} | Waiting for a Twi speaker |
| `ret.receipt.value` | Value: {amount} | Boɔ: {amount} | Waiting for a Twi speaker |
| `ret.receipt.offDebt` | {amount} off what is owed | {amount} afi ɛka no so | Waiting for a Twi speaker |
| `ret.receipt.back` | {amount} back in {method} | {amount} san ma wɔ {method} mu | Waiting for a Twi speaker |
| `ret.receipt.credit` | {amount} kept as credit | {amount} a wɔakora sɛ sika wɔ ne so | Waiting for a Twi speaker |
| `ret.receipt.none` | {amount} not refunded | {amount} a wɔnsan mmaeɛ | Waiting for a Twi speaker |
| `exch.title` | Exchange | Nsesa | Waiting for a Twi speaker |
| `exch.out` | {qty} × {name} out | {qty} × {name} akɔ | Waiting for a Twi speaker |
| `exch.paid` | Paid {amount} in {method} | Watua {amount} wɔ {method} mu | Waiting for a Twi speaker |
| `exch.credit` | {amount} on credit | {amount} yɛ ɛka | Waiting for a Twi speaker |
| `op.correction.create` | Return or exchange | Nneɛma a wɔasan de aba anaa nsesa | Waiting for a Twi speaker |
| `errors.code.CORRECTION_TOTALS_MISMATCH` | The return's figures didn't match the server's. | Nneɛma a wɔasan de aba no akontaa ne server no deɛ ansɛ. | Waiting for a Twi speaker |
| `history.type.return` | Return | Nneɛma a wɔasan de aba | Waiting for a Twi speaker |
| `history.type.exchange` | Exchange | Nsesa | Waiting for a Twi speaker |

## FE9 part B: exchanges

An exchange is a return and a sale in **one permanent record**: some items come back from one sale, others go out. Like a return it has its own receipt number, and the original sale shows **"Exchanged"** with the exchange beneath it.

### What goes out is priced like a sale

Items going out can be any product or size the shop still sells. Each is priced exactly like a line in a sale, at the **original sale's** price type (retail or wholesale). A different price needs a note (the same quick notes as Sell). Each names the price version the phone used, so the server can tell whether the price changed in between. A size showing 0 in stock still goes out (as when selling); the server flags it.

### Both stock lines change at once

An exchange of size 40 for 41 saves two stock movements in the same step: **exchanged in** (size 40 up) and **exchanged out** (size 41 down). If the server refuses the exchange, both go back.

### Settling the difference

- **More goes out:** the customer pays the difference **now** (cash or MoMo), **on credit**, or **part now and the rest on credit**. Credit needs the sale's own customer, so a sale without a customer is paid now.
- **Less goes out:** the difference is settled **exactly like a return**: off what's still owed on this sale first, then money back, kept as credit, or no refund.
- **The same:** an even swap: "Even swap: nothing to pay or give back."

### Returning what went out in an exchange

The bag a customer got in an exchange can come back later. On Return items (or Exchange items) it's listed under the sale's own lines as "From exchange K7M-0060", valued at the price it went out at. Its return period counts from the exchange's date, not the sale's. The phone sends it as `exchangeItemId`.

### Browser walk-through (FE9 part B)

| Check | Result |
|---|---|
| **FE9 Done when:** an exchange of size 40 for 41 updates both stock lines (40: 2 → 3, 41: 5 → 4); an even swap; sent and accepted | Passed (30 Nov 2026) |
| The exchange receipt on WhatsApp: "Exchange for …", Coming back, Going out, "Even swap" | Passed |
| **FE9 Done when:** the original sale shows "Exchanged" with the exchange beneath it | Passed |
| A dearer swap (GH₵ 120.00 for GH₵ 150.00): "The customer pays GH₵ 30.00", a choice is needed; GH₵ 10.00 now in cash and GH₵ 20.00 on credit: the customer owes GH₵ 20.00 more | Passed |
| The bag that went out in that exchange comes back later ("From exchange …", at GH₵ 150.00), off what is owed for the sale first; the server accepted it as an exchange item | Passed |
| Airplane mode: an exchange is saved at once, then sent | Passed |
| Nothing in "Needs attention" | Passed |
| Twi at 360px with 130% text: Exchange items (with the product picker), the exchange's page, the sale | Passed |
| A cheaper swap (settled like a return) | Covered by the tests only |
| Two phones returning the same item offline (FE3.5 cases after FE9): both saved, nothing in "Needs attention" on either phone, the second flagged "More came back than was sold" on the sale; stock follows both (4 → 6) until a count | Passed (30 Nov 2026) |

### Twi to check (FE9 part B)

| Key | English | Draft Twi | Checked |
|---|---|---|---|
| `exch.titleItems` | Exchange items | Sesa nneɛma | Waiting for a Twi speaker |
| `exch.comingBack` | Coming back | Deɛ ɛresan aba | Waiting for a Twi speaker |
| `exch.goingOut` | Going out | Deɛ ɛrekɔ | Waiting for a Twi speaker |
| `exch.add` | Add what goes out | Fa deɛ ɛrekɔ ka ho | Waiting for a Twi speaker |
| `exch.pick` | Choose what goes out | Yi deɛ ɛrekɔ | Waiting for a Twi speaker |
| `exch.priceHint` | Leave empty for the set price ({price}). A different price needs a note. | Gyae no hunu na yɛde boɔ a wɔahyɛ ({price}) adi dwuma. Boɔ foforɔ hia nkyerɛmu. | Waiting for a Twi speaker |
| `exch.wentOutAt` | Went out at {price} each | Ɛkɔɔ {price} biara | Waiting for a Twi speaker |
| `exch.fromExchange` | From exchange {receipt} | Firi nsesa {receipt} mu | Waiting for a Twi speaker |
| `exch.valueOut` | Value going out | Deɛ ɛrekɔ no boɔ | Waiting for a Twi speaker |
| `exch.error.nothingBack` | Choose what is coming back. | Yi deɛ ɛresan aba. | Waiting for a Twi speaker |
| `exch.error.nothingOut` | Choose what goes out. | Yi deɛ ɛrekɔ. | Waiting for a Twi speaker |
| `exch.error.choosePay` | Choose how the customer pays the difference. | Yi sɛdeɛ adetɔfoɔ no bɛtua nsonsonoeɛ no. | Waiting for a Twi speaker |
| `exch.error.needsCustomer` | Only a sale with a customer can go on credit. | Adetɔn a adetɔfoɔ wɔ ho nko ara na ɛbɛtumi ayɛ ɛka. | Waiting for a Twi speaker |
| `exch.error.partAmount` | The part paid now must be more than 0 and less than {amount}. | Deɛ wɔtua seesei no nsene 0 na ɛnnu {amount}. | Waiting for a Twi speaker |
| `exch.customerPays` | The customer pays {amount}: | Adetɔfoɔ no bɛtua {amount}: | Waiting for a Twi speaker |
| `exch.pay.now` | Now in {method} | Seesei wɔ {method} mu | Waiting for a Twi speaker |
| `exch.pay.credit` | On credit | Ɛka | Waiting for a Twi speaker |
| `exch.pay.part` | Part now, the rest on credit | Fa bi seesei, deɛ aka yɛ ɛka | Waiting for a Twi speaker |
| `exch.noCredit` | This sale has no customer, so the difference is paid now. | Adetɔfoɔ biara nni saa adetɔn yi ho, enti wɔtua nsonsonoeɛ no seesei. | Waiting for a Twi speaker |
| `exch.partMethod` | Paid now in | Wɔtua seesei wɔ | Waiting for a Twi speaker |
| `exch.partAmount` | Amount paid now | Sika a wɔtua seesei | Waiting for a Twi speaker |
| `exch.even` | Even swap: nothing to pay or give back. | Nsesa pɛpɛɛpɛ: biribiara nni hɔ a wɔbɛtua anaa wɔde bɛsan ama. | Waiting for a Twi speaker |
| `exch.split.paid` | {amount} paid now in {method} | {amount} wɔatua seesei wɔ {method} mu | Waiting for a Twi speaker |
| `exch.split.credit` | {amount} on credit for {name} | {amount} yɛ ɛka ma {name} | Waiting for a Twi speaker |
| `exch.confirmTitle` | Confirm the exchange | Si nsesa no so dua | Waiting for a Twi speaker |
| `exch.confirm` | Confirm exchange | Si nsesa so dua | Waiting for a Twi speaker |
| `exch.permanent` | A confirmed exchange can't be changed. A mistake is fixed with a return or a new sale. | Nsesa a wɔasi so dua no, wɔntumi nsesa. Mfomsoɔ biara, wɔde san-de-ba anaa adetɔn foforɔ siesie. | Waiting for a Twi speaker |
| `exch.saved` | Exchange saved: {receipt} | Wɔakora nsesa no: {receipt} | Waiting for a Twi speaker |
| `exch.receipt.of` | Exchange for {receipt} | Nsesa ma {receipt} | Waiting for a Twi speaker |
| `exch.receipt.back` | Coming back: | Deɛ ɛsan baeɛ: | Waiting for a Twi speaker |
| `exch.receipt.out` | Going out: | Deɛ ɛkɔeɛ: | Waiting for a Twi speaker |
| `exch.receipt.valueOut` | Value going out: {amount} | Deɛ ɛkɔeɛ no boɔ: {amount} | Waiting for a Twi speaker |

## FE10: expenses

Money paid out of the shop's cash or MoMo: the market levy, porters, transport. **Everyone records expenses** (owner's decision, 30 Nov 2026: an associate often pays the porters from their own cash); only the owner and a manager can **reverse** one. The phone's local database moved to **version 7**, and it now also stores the server's **day closes** (BE12), so a closed day never stops a phone syncing; they're shown from FE11.

### Recording one in seconds

Today → **Add expense**: type the amount, tap what it was for, Save, then confirm. Cash is already chosen (MoMo is one tap, if it's switched on). The categories you use most come first; after them come the **ready-made** ones in your language: Market levy, Transport, Porters, Food, Bags and packaging, Phone and data, Rent. A ready-made one only becomes a real category the first time it's used. Before adding it, the phone looks for one the shop already has with that name (capitals and spaces don't matter), so the shop never gets two "Porters" from one phone. A description is optional with a category and required without one. **Earlier day** records something paid yesterday or up to 7 days back; it counts on that day.

### An expense is never changed

Like sales, an expense is permanent. A wrong one is **reversed in full**, with a reason; the original stays and shows "Reversed" with the reason beside it. Then **Record the right amount** opens Add expense with the category, method and description filled in. Only the amount is left blank, because the amount was the mistake. A reversal counts on the day it was made, so if last Tuesday's expense is reversed today, today's total goes down. An expense can only be reversed once, and a reversal can't be reversed.

### A phone must know its shop first

Every expense names the shop it was paid from. A brand-new phone only learns its shop in its first sync, so until then Add expense says "This phone hasn't finished its first sync…" and saves nothing. (Found in the walk-through: an associate's expense made seconds after signing in for the first time was refused by the server.)

### Categories

The owner or a manager can rename a category, or hide it and show it again (Today → Categories). A hidden one isn't offered any more, not even as ready-made, but past expenses keep its name. If two phones add the same name offline, the server keeps both and the app says "You already have a category with this name".

### Browser walk-through (FE10)

| Check | Result |
|---|---|
| **FE10 Done when:** an expense (GH₵ 20.00, Porters, Cash) is recorded well under 10 seconds and appears in Today with the cash total | Passed (30 Nov 2026) |
| Sent and accepted; the ready-made "Porters" became one category of the shop; the server's business day came back | Passed |
| A category or description is needed; an expense for "Yesterday" appears on yesterday, not today | Passed |
| **FE10 Done when:** a correction shows beside its original ("Reversed" and the reason); a reason is required; no second reversal; "Record the right amount" fills in the category and description; the day's cash comes to GH₵ 2.00 | Passed |
| Airplane mode: saved and shown at once ("Not sent yet"), then sent | Passed |
| Hiding "Food" stops it being offered (not even as ready-made) while past expenses keep its name; showing it again works | Passed |
| Nothing in "Needs attention" on the owner's phone | Passed |
| A sales associate records an expense (accepted); no Reverse, no Categories; "To correct an expense, ask the manager." The owner sees it after syncing | Passed (after the fix above) |
| Twi at 360px with 130% text: Today, Add expense (all categories), Categories | Passed |

### Twi to check (FE10)

| Key | English | Draft Twi | Checked |
|---|---|---|---|
| `today.expenses` | Expenses | Ka a yɛbɔ | Waiting for a Twi speaker |
| `expense.add` | Add expense | Kyerɛw ka a wobɔeɛ | Waiting for a Twi speaker |
| `expense.title` | Add expense | Kyerɛw ka a wobɔeɛ | Waiting for a Twi speaker |
| `expense.amount` | Amount | Sika dodoɔ | Waiting for a Twi speaker |
| `expense.category` | What was it for? | Ɛyɛ deɛ ɛbɛyɛ dɛn? | Waiting for a Twi speaker |
| `expense.showAll` | Show all | Kyerɛ ne nyinaa | Waiting for a Twi speaker |
| `expense.method` | Paid with | Wɔde tuaeɛ | Waiting for a Twi speaker |
| `expense.description` | Description | Nkyerɛmu | Waiting for a Twi speaker |
| `expense.descriptionHint` | Needed when no category is chosen. | Ɛhia sɛ wonyi nkyekyɛmu biara a. | Waiting for a Twi speaker |
| `expense.day` | Which day? | Da bɛn? | Waiting for a Twi speaker |
| `expense.day.today` | Today | Ɛnnɛ | Waiting for a Twi speaker |
| `expense.day.yesterday` | Yesterday | Ɛnnora | Waiting for a Twi speaker |
| `expense.day.earlier` | Earlier day | Da a atwam | Waiting for a Twi speaker |
| `expense.error.amount` | Enter an amount more than 0. | Kyerɛw sika a ɛboro 0. | Waiting for a Twi speaker |
| `expense.error.tooMuch` | That amount is too large. | Saa sika no dɔɔso dodo. | Waiting for a Twi speaker |
| `expense.error.categoryOrDescription` | Choose what it was for, or write a description. | Yi deɛ ɛyɛ maa, anaa kyerɛw nkyerɛmu. | Waiting for a Twi speaker |
| `expense.error.method` | Choose how it was paid. | Yi sɛdeɛ wɔtuaeɛ. | Waiting for a Twi speaker |
| `expense.confirmTitle` | Save this expense? | Wobɛkora saa ka yi? | Waiting for a Twi speaker |
| `expense.confirm` | Save expense | Kora ka no | Waiting for a Twi speaker |
| `expense.permanent` | A saved expense can't be changed. A mistake is fixed by reversing it. | Ka a wɔakora no, wɔntumi nsesa. Mfomsoɔ biara, wɔsan no. | Waiting for a Twi speaker |
| `expense.saved` | Expense saved. | Wɔakora ka no. | Waiting for a Twi speaker |
| `expense.none` | No expenses on this day. | Ka biara nni saa da yi. | Waiting for a Twi speaker |
| `expense.total` | Total expenses | Ka no nyinaa | Waiting for a Twi speaker |
| `expense.reverse` | Reverse | San no | Waiting for a Twi speaker |
| `expense.reverseTitle` | Reverse this expense | San saa ka yi | Waiting for a Twi speaker |
| `expense.reverseText` | This cancels {amount} ({what}) in full. Then record the right amount. | Yei pepa {amount} ({what}) nyinaa. Afei kyerɛw sika a ɛteɛ no. | Waiting for a Twi speaker |
| `expense.reverseNote` | A reversal can't be changed or reversed. | Wɔntumi nsesa nsan-nkyerɛw biara, na wɔntumi nsan no nso. | Waiting for a Twi speaker |
| `expense.reverseReason` | Why? | Adɛn? | Waiting for a Twi speaker |
| `expense.reasonError` | Write why (up to 200 letters). | Kyerɛw deɛ enti (nkyerɛwdeɛ 200 mu). | Waiting for a Twi speaker |
| `expense.reversed` | Reversed | Wɔasan no | Waiting for a Twi speaker |
| `expense.reversedNow` | Reversed. Now record the right amount. | Wɔasan no. Afei kyerɛw sika a ɛteɛ no. | Waiting for a Twi speaker |
| `expense.reversal` | Reversal | Nsan-nkyerɛw | Waiting for a Twi speaker |
| `expense.reversalOf` | Reverses {what} from {day} | Ɛsan {what} a ɛfiri {day} | Waiting for a Twi speaker |
| `expense.recordRight` | Record the right amount | Kyerɛw sika a ɛteɛ | Waiting for a Twi speaker |
| `expense.askManager` | To correct an expense, ask the manager. | Sɛ wopɛ sɛ wosiesie ka bi a, bisa manager no. | Waiting for a Twi speaker |
| `expense.categories` | Categories | Nkyekyɛmu | Waiting for a Twi speaker |
| `expense.cat.title` | Expense categories | Ka nkyekyɛmu | Waiting for a Twi speaker |
| `expense.cat.rename` | Rename | Sesa din | Waiting for a Twi speaker |
| `expense.cat.hide` | Hide | Fa sie | Waiting for a Twi speaker |
| `expense.cat.show` | Show again | San kyerɛ | Waiting for a Twi speaker |
| `expense.cat.hidden` | Hidden | Wɔde asie | Waiting for a Twi speaker |
| `expense.cat.none` | No categories yet. One is added the first time you use it. | Nkyekyɛmu biara nni hɔ. Wɔde bi ka ho berɛ a edi kan wode di dwuma. | Waiting for a Twi speaker |
| `expense.cat.duplicate` | You already have a category with this name. | Wowɔ nkyekyɛmu a ɛwɔ saa din yi dada. | Waiting for a Twi speaker |
| `expense.cat.name` | Name | Din | Waiting for a Twi speaker |
| `expense.cat.nameError` | Enter a name (up to 60 letters). | Kyerɛw din (nkyerɛwdeɛ 60 mu). | Waiting for a Twi speaker |
| `expense.cat.notSent` | Not sent yet: it can be changed once it is sent. | Wɔmmfaa no nkɔeɛ: wobɛtumi asesa no wɔ ne kɔ akyi. | Waiting for a Twi speaker |
| `expense.starter.market_levy` | Market levy | Dwam tow | Waiting for Dad to check (ready-made category) |
| `expense.starter.transport` | Transport | Lɔre ka | Waiting for Dad to check (ready-made category) |
| `expense.starter.porters` | Porters | Kayayei | Waiting for Dad to check (ready-made category) |
| `expense.starter.food` | Food | Aduane | Waiting for Dad to check (ready-made category) |
| `expense.starter.bags_packaging` | Bags and packaging | Nkotokuo ne nneɛma a wɔde bɔ mu | Waiting for Dad to check (ready-made category) |
| `expense.starter.phone_data` | Phone and data | Fon ne data | Waiting for Dad to check (ready-made category) |
| `expense.starter.rent` | Rent | Dan ka | Waiting for Dad to check (ready-made category) |
| `op.expense.create` | Expense | Ka | Waiting for a Twi speaker |
| `op.expenseCategory.upsert` | Expense category | Ka nkyekyɛmu | Waiting for a Twi speaker |
| `expense.noShopYet` | This phone hasn't finished its first sync, so it doesn't know the shop yet. Connect to the internet once, then try again. | Saa fon yi nnya nwieeɛ ne sync a edi kan, enti ɛnnim shop no. Fa ho bɔ intanɛt pɛn, na san sɔ hwɛ. | Waiting for a Twi speaker |

## FE11: Today and closing the day (part A: Today)

FE11 is built in two halves (decided 30 Nov 2026): **part A**, Today and past days; **part B**, closing the day.

### One rule, on the phone and on the server

A day's money is worked out by **the day rule**, written once in `api.md` and copied exactly into the server and the app (`src/lib/dayRule.js`). The app's copy is tested against the **same worked-by-hand cases** as the server's (read from `api.md` itself), in any order of the records. So Today works **offline**: a manager can see the day, and later close it, with no connection. The server's day report (`GET /api/reports/day`) uses the same rule and is the **check**: for the same records, both must give exactly the same figures.

The phone only counts what has reached it. Its own unsent records are included at once, and the day shows **"Updating…"** until they're sent. Another phone's unsent sale counts once that phone syncs.

### What the day rule adds up

- **Sales** (how many and how much), **on credit** (including the credit part of exchanges), **debts collected**, **money given back** (refunds), **expenses**, and **debts brought forward** on their own line: they're old debts from the notebook, never sales.
- **Money by method** (Cash, MoMo): sales paid that way + debts collected + extra paid in exchanges − refunds − expenses (plus, for cash, the change started with, part B). That's what the till and the MoMo balance should show.
- A **reversal counts on its own day**: a repayment reversed today lowers today's figures, not last week's.
- **Profit** (owner only): each line's price minus its cost, plus what returns and exchanges changed, minus expenses. A missing cost price makes it **"Incomplete: cost price missing"**. Debts written off and stock losses are shown on their own, **"Not taken off profit above"**. A sale made on this phone a minute ago (not sent yet) uses today's cost price, which is what the server will record.

### Who sees what

- **Owner and manager:** "Today", "Closed" or "Not closed yet", the sales summary, **profit (owner only, "Only you can see this")**, **Owed to you** with how many to remind today, **To check** (only when there's something: refunds to check, counts to check, other flags, low stock, Needs attention), then rows that open **By person**, **Price changes**, **Stock losses** and **Expenses**.
- **Sales associate: "My day"**: only their own sales (their phone holds nothing else), **"Cash in your hand should be GH₵ …"**, their sales and expenses, and New sale. No profit, no checks, no other people.

### Things to check

Every flag the server raised on a record of that day, in words: "Over credit limit", "Older price used", "Check this count: a sale near the count time arrived late", "Closed twice: check which count is right". A **refund to check** says how much more went back than was paid, now that the server keeps that amount (`refundExcessMinor`, owner and manager only): "Refund to check: GH₵ 100.00 more was given back in Cash than was paid for sale K7M-0042". When the amount is 0, the refund was flagged only because the sale's debt was still owed, and it says so. Returns saved before the server kept the amount keep the earlier wording: "Refund to check: return K7M-0051 on sale K7M-0042 gave back more than was paid for it". Each opens the record it's about.

### Browser walk-through (FE11 part A)

| Check | Result |
|---|---|
| **FE11 Done when:** the phone's figures for today, worked out offline with the day rule, equal the server's day report exactly (totals, money by method, by person, profit) | Passed (1 Dec 2026) |
| The phone's things to check equal the server's list for the day | Passed |
| **FE11 Done when (owner):** "Refunds to check" and "Counts to check" on Today; the list says "Refund to check: return … on sale … gave back more than was paid for it" and "Check this count: …"; profit "Only you can see this" | Passed |
| The rows open their lists: price changes (agreed and set price, the note), stock losses ("Counted 8, expected 9", "Not taken off profit above"), by person (money in and out by method) | Passed (stock losses re-checked on its own: the first look came before the list had drawn) |
| Past days: the arrow shows yesterday (its profit, no "Owed to you") | Passed |
| Airplane mode: a new record counts at once with "Updating…", which goes once sent | Passed |
| **FE11 Done when (associate):** "My day" with their own sales and "Cash in your hand should be"; no refunds or counts to check, no profit, no by person; the checks list is closed to them; their phone holds no refund flag | Passed |
| Twi at 360px with 130% text: Today, things to check, by person, price changes | Passed |
| Nothing in "Needs attention" on either phone | Passed |

### Twi to check (FE11 part A)

| Key | English | Draft Twi | Checked |
|---|---|---|---|
| `today.myDay` | My day | Me da | Waiting for a Twi speaker |
| `today.closed` | Closed | Wɔato mu | Waiting for a Twi speaker |
| `today.notClosed` | Not closed yet | Wɔnto mu nnya | Waiting for a Twi speaker |
| `today.updating` | Updating… | Ɛreyɛ foforɔ… | Waiting for a Twi speaker |
| `today.sales.one` | {count} sale | Adetɔn {count} | Waiting for a Twi speaker |
| `today.sales.other` | {count} sales | Adetɔn {count} | Waiting for a Twi speaker |
| `today.mySales.one` | Your {count} sale | Wo adetɔn {count} | Waiting for a Twi speaker |
| `today.mySales.other` | Your {count} sales | Wo adetɔn {count} | Waiting for a Twi speaker |
| `today.onCredit` | On credit | Ɛka so | Waiting for a Twi speaker |
| `today.collected` | Debts collected | Ɛka a wɔagye | Waiting for a Twi speaker |
| `today.refunds` | Money given back | Sika a wɔde asan ama | Waiting for a Twi speaker |
| `today.broughtForward` | Debts brought forward (not sales) | Ɛka a efiri krataa mu (ɛnyɛ adetɔn) | Waiting for a Twi speaker |
| `today.cashInHand` | Cash in your hand should be | Sika a ɛsɛ sɛ ɛwɔ wo nsam | Waiting for a Twi speaker |
| `today.profitToday` | Profit today | Mfasoɔ ɛnnɛ | Waiting for a Twi speaker |
| `today.profit` | Profit | Mfasoɔ | Waiting for a Twi speaker |
| `today.onlyYou` | Only you can see this | Wo nko ara na wohu yei | Waiting for a Twi speaker |
| `today.incomplete` | Incomplete: cost price missing | Ɛnnyɛ pɛ: ɛtɔ boɔ nni hɔ | Waiting for a Twi speaker |
| `today.writtenOff` | Debts written off | Ɛka a wɔapepa | Waiting for a Twi speaker |
| `today.notTakenOff` | Not taken off profit above | Wɔnnyii no mfiri mfasoɔ a ɛwɔ soro no mu | Waiting for a Twi speaker |
| `today.owedToYou` | Owed to you | Ɛka a wɔde wo | Waiting for a Twi speaker |
| `today.toRemind.one` | {count} to remind today | Obiako {count} na ɛsɛ sɛ wokae no ɛnnɛ | Waiting for a Twi speaker |
| `today.toRemind.other` | {count} to remind today | Nnipa {count} na ɛsɛ sɛ wokae wɔn ɛnnɛ | Waiting for a Twi speaker |
| `today.toCheck` | To check | Deɛ ɛsɛ sɛ wohwɛ | Waiting for a Twi speaker |
| `today.refundsToCheck.one` | {count} refund to check | Sika a wɔde asan ama {count} a ɛsɛ sɛ wohwɛ | Waiting for a Twi speaker |
| `today.refundsToCheck.other` | {count} refunds to check | Sika a wɔde asan ama {count} a ɛsɛ sɛ wohwɛ | Waiting for a Twi speaker |
| `today.countsToCheck.one` | {count} count to check | Akontaabuo {count} a ɛsɛ sɛ wohwɛ | Waiting for a Twi speaker |
| `today.countsToCheck.other` | {count} counts to check | Akontaabuo {count} a ɛsɛ sɛ wohwɛ | Waiting for a Twi speaker |
| `today.otherChecks.one` | {count} other thing to check | Adeɛ foforɔ {count} a ɛsɛ sɛ wohwɛ | Waiting for a Twi speaker |
| `today.otherChecks.other` | {count} other things to check | Nneɛma foforɔ {count} a ɛsɛ sɛ wohwɛ | Waiting for a Twi speaker |
| `today.lowStock.one` | {count} size low on stock | Kɛseɛ {count} a nneɛma asua | Waiting for a Twi speaker |
| `today.lowStock.other` | {count} sizes low on stock | Kɛseɛ {count} a nneɛma asua | Waiting for a Twi speaker |
| `today.needsAttention.one` | {count} record needs attention | Nkyerɛwee {count} hia wo adwene | Waiting for a Twi speaker |
| `today.needsAttention.other` | {count} records need attention | Nkyerɛwee {count} hia wo adwene | Waiting for a Twi speaker |
| `today.byPerson` | By person | Ɔbiara deɛ | Waiting for a Twi speaker |
| `today.priceChanges` | Price changes | Boɔ a wɔsesaeɛ | Waiting for a Twi speaker |
| `today.stockLosses` | Stock losses | Nneɛma a ayera | Waiting for a Twi speaker |
| `today.mySalesList` | My sales | Me adetɔn | Waiting for a Twi speaker |
| `today.newSale` | New sale | Adetɔn foforɔ | Waiting for a Twi speaker |
| `today.nobody` | Nothing recorded on this day. | Wɔnkyerɛw hwee saa da yi. | Waiting for a Twi speaker |
| `today.noPriceChanges` | No prices were changed on this day. | Wɔansesa boɔ biara saa da yi. | Waiting for a Twi speaker |
| `today.noLosses` | No stock was lost on this day. | Nneɛma biara anyera saa da yi. | Waiting for a Twi speaker |
| `today.nothingToCheck` | Nothing to check on this day. | Biribiara nni hɔ a ɛsɛ sɛ wohwɛ saa da yi. | Waiting for a Twi speaker |
| `today.inOut` | {method}: {in} in, {out} out | {method}: {in} baeɛ, {out} kɔeɛ | Waiting for a Twi speaker |
| `today.countShort` | Counted {found}, expected {expected} | Wɔkan {found}, na wɔhwɛ kwan {expected} | Waiting for a Twi speaker |
| `today.refundCheck` | Refund to check: return {receipt} on sale {sale} gave back more than was paid for it | Sika a wɔde asan ama a ɛsɛ sɛ wohwɛ: san-de-ba {receipt} wɔ adetɔn {sale} so de sika a ɛboro deɛ wɔtuaeɛ asan ama | Waiting for a Twi speaker |
| `today.checkType.sale` | Sale | Adetɔn | Waiting for a Twi speaker |
| `today.checkType.correction` | Return or exchange | San-de-ba anaa nsesa | Waiting for a Twi speaker |
| `today.checkType.repayment` | Repayment | Ɛka tua | Waiting for a Twi speaker |
| `today.checkType.expense` | Expense | Ka | Waiting for a Twi speaker |
| `today.checkType.stockMovement` | Stock removed | Nneɛma a wɔyii | Waiting for a Twi speaker |
| `today.checkType.stockCount` | Count to check | Akontaabuo a ɛsɛ sɛ wohwɛ | Waiting for a Twi speaker |
| `today.checkType.dayClose` | Day close | Da no to mu | Waiting for a Twi speaker |
| `day.flag.closedTwice` | Closed twice: check which count is right | Wɔato mu mprenu: hwɛ akontaabuo a ɛteɛ | Waiting for a Twi speaker |
| `day.flag.clockSkew` | The phone's clock looked wrong | Fon no dɔnhwerew no ayɛ sɛ ɛnteɛ | Waiting for a Twi speaker |

## FE11 part B: closing the day

At the end of the day the owner or a manager counts the cash drawer and checks the MoMo balance, and the phone compares them with what it **expected**. It works offline.

### What a close holds

**Today → Close the day** (owner and manager; today or one of the 7 days before):
- **Change I started with** (cash only): the cash put in the drawer in the morning. It's added to the expected cash, and it's filled in from the last close.
- **One line per payment method**: what the phone expects (the day rule, from the records on this phone) and a box for what was **counted**. The difference is shown in words, "GH₵ 5.00 short" or "GH₵ 5.00 over", and needs a reason: Gave wrong change, Expense not recorded, Counted wrong, Don't know, or Other with a note.
- Optional notes, then a one-tap confirmation.

Today then says **"Closed"**, with the close underneath: who closed it and when, counted against expected for each method, the reason, and the change started with.

### A close is never changed: close again

Like a sale, a close is permanent. If it was wrong (a recount, a late sale), the owner or a manager taps **Close again**. The new close says which close it replaces and **why**. The server numbers a day's closes (1, 2, 3…); the latest is the one that counts, and the earlier ones stay, shown beneath ("1 earlier close"). If two phones close the same day offline, both are kept and the later one is marked **"Closed twice: check which count is right"**.

### Arrived after closing

The phone can only expect what has reached it. A sale still on an associate's phone (offline) when the day was closed reaches the server later. It still counts on its own day, but the close doesn't change. Instead the close shows **"1 record arrived after closing: GH₵ 30.00 Cash."**, and when the late records add up exactly to the difference it adds **"That explains the difference."** The phone works this out from when each record reached the server, compared with when the close did.

### Browser walk-through (FE11 part B)

| Check | Result |
|---|---|
| Close the day: expected per method with the change started with, "GH₵ 5.00 short", a reason needed, a one-tap confirmation; Today then shows "Closed", "Closed at … by You", "GH₵ 5.00 short · Gave wrong change" | Passed (1 Dec 2026) |
| The server keeps the close exactly as sent (close 1, the same lines, the change started with), and its own expected cash for the day equals the phone's | Passed |
| Arrived after closing: a GH₵ 30.00 cash sale made after the close shows "1 record arrived after closing: GH₵ 30.00 Cash."; the server counts the same | Passed |
| Close again in airplane mode: the change started with is filled in, a reason is needed, saved at once ("Not sent yet", "Closed again: …", "1 earlier close"); once sent, the server has close 2 in effect replacing close 1, which is kept and shown beneath | Passed |
| A sales associate never sees Close the day or the closes, and the close screen is closed to them | Passed |
| Twi at 360px with 130% text: Today with the close, Close again, the closes list | Passed |
| Nothing in "Needs attention" on either phone | Passed |
| Two phones closing the same day offline ("Closed twice") | Not walked through (only one owner or manager phone in the test); the phone shows the server's `closedTwice` flag in words, covered by the tests |

### Refund to check: the amount (after FE11)

| Key | English | Draft Twi | Checked |
|---|---|---|---|
| `today.refundCheckAmount` | Refund to check: {amount} more was given back in {method} than was paid for sale {sale} | Sika a wɔde asan ama a ɛsɛ sɛ wohwɛ: wɔde {amount} wɔ {method} mu asan ama a ɛboro deɛ wɔtuaa adetɔn {sale} no | Waiting for a Twi speaker |
| `today.refundCheckDebt` | Refund to check: return {receipt} on sale {sale} gave money back while the sale's debt was still owed | Sika a wɔde asan ama a ɛsɛ sɛ wohwɛ: san-de-ba {receipt} wɔ adetɔn {sale} so de sika san maeɛ berɛ a adetɔn no ɛka da so wɔ hɔ | Waiting for a Twi speaker |

The amount was checked by the tests (all three wordings); not yet seen in the browser (the local backend wasn't running).

### Twi to check (FE11 part B)

| Key | English | Draft Twi | Checked |
|---|---|---|---|
| `close.title` | Close the day | To da no mu | Waiting for a Twi speaker |
| `close.again` | Close again | San to mu bio | Waiting for a Twi speaker |
| `close.tooOld` | Only today and the 7 days before can be closed. | Ɛnnɛ ne nnafua 7 a atwam nko ara na wobɛtumi ato mu. | Waiting for a Twi speaker |
| `close.replaces` | This replaces the close made at {time}. The earlier one is kept. | Yei si deɛ wɔtoo mu {time} no ananmu. Wɔkora kane no. | Waiting for a Twi speaker |
| `close.unsent` | Some of this day's records are still on this phone. They're counted below. | Saa da yi nkyerɛwee bi da so wɔ saa fon yi so. Wɔakan wɔn wɔ aseɛ ha. | Waiting for a Twi speaker |
| `close.onlyThisPhone` | Expected amounts count what has reached this phone. Anything still on another phone shows later as "arrived after closing". | Deɛ wɔhwɛ kwan no kan deɛ adu saa fon yi so. Deɛ ɛda so wɔ fon foforɔ so bɛda adi akyire sɛ "ɛbaeɛ wɔ to mu akyi". | Waiting for a Twi speaker |
| `close.start` | Change I started with | Nsesa a mede hyɛɛ aseɛ | Waiting for a Twi speaker |
| `close.startHint` | Cash put in the drawer at the start of the day. It's added to the expected cash. | Sika a wode guu adaka mu wɔ da no ahyɛaseɛ. Wɔde ka sika a wɔhwɛ kwan no ho. | Waiting for a Twi speaker |
| `close.expected` | Expected | Deɛ wɔhwɛ kwan | Waiting for a Twi speaker |
| `close.counted` | Counted | Deɛ wɔkan | Waiting for a Twi speaker |
| `close.matches` | Matches | Ɛyɛ pɛ | Waiting for a Twi speaker |
| `close.short` | {amount} short | Ɛsua {amount} | Waiting for a Twi speaker |
| `close.over` | {amount} over | Ɛboro so {amount} | Waiting for a Twi speaker |
| `close.why` | Why is it different? | Adɛn nti na ɛnyɛ pɛ? | Waiting for a Twi speaker |
| `close.reason.wrong_change.label` | Gave wrong change | Wɔde nsesa a ɛnteɛ maeɛ | Waiting for a Twi speaker |
| `close.reason.expense_not_recorded.label` | Expense not recorded | Wɔankyerɛw ka bi | Waiting for a Twi speaker |
| `close.reason.counted_wrong.label` | Counted wrong | Wɔkan no mfomsoɔ | Waiting for a Twi speaker |
| `close.reason.unknown.label` | Don't know | Mennim | Waiting for a Twi speaker |
| `close.reason.other.label` | Other | Foforɔ | Waiting for a Twi speaker |
| `close.whatHappened` | What happened? | Ɛdeɛn na ɛsiiɛ? | Waiting for a Twi speaker |
| `close.notes` | Notes | Nsɛm | Waiting for a Twi speaker |
| `close.replaceReason` | Why close again? | Adɛn nti na woresan ato mu? | Waiting for a Twi speaker |
| `close.confirmTitle` | Close {day}? | To {day} mu? | Waiting for a Twi speaker |
| `close.confirmAgainTitle` | Close {day} again? | San to {day} mu bio? | Waiting for a Twi speaker |
| `close.confirm` | Close the day | To da no mu | Waiting for a Twi speaker |
| `close.confirmAgain` | Close again | San to mu bio | Waiting for a Twi speaker |
| `close.permanent` | A close can't be changed. If it's wrong, close the day again with a reason; the earlier close is kept. | Wɔntumi nsesa to mu. Sɛ ɛnteɛ a, san to da no mu bio ka deɛ enti; wɔkora kane no. | Waiting for a Twi speaker |
| `close.countedOf` | {counted} counted · {expected} expected | {counted} wɔkan · {expected} wɔhwɛ kwan | Waiting for a Twi speaker |
| `close.closedBy` | Closed at {time} by {name} | Wɔtoo mu {time}, {name} | Waiting for a Twi speaker |
| `close.earlier` | Earlier close: {time} by {name} | To mu a ɛdi kan: {time}, {name} | Waiting for a Twi speaker |
| `close.againReason` | Closed again: {reason} | Wɔsan too mu: {reason} | Waiting for a Twi speaker |
| `close.startWas` | Change started with: {amount} | Nsesa a wɔde hyɛɛ aseɛ: {amount} | Waiting for a Twi speaker |
| `close.arrivedAfter.one` | {count} record arrived after closing: {amounts}. | Nkyerɛwee {count} baeɛ wɔ to mu akyi: {amounts}. | Waiting for a Twi speaker |
| `close.arrivedAfter.other` | {count} records arrived after closing: {amounts}. | Nkyerɛwee {count} baeɛ wɔ to mu akyi: {amounts}. | Waiting for a Twi speaker |
| `close.explains` | That explains the difference. | Ɛno na ɛkyerɛ nsonsonoeɛ no ase. | Waiting for a Twi speaker |
| `close.earlierRow.one` | {count} earlier close | To mu {count} a ɛdi kan | Waiting for a Twi speaker |
| `close.earlierRow.other` | {count} earlier closes | To mu {count} a ɛdi kan | Waiting for a Twi speaker |
| `close.allTitle` | Closes of the day | Da no to mu | Waiting for a Twi speaker |
| `close.none` | This day hasn't been closed. | Wɔnnya nto saa da yi mu. | Waiting for a Twi speaker |
| `close.error.counted` | Enter what was counted (0 if nothing). | Kyerɛw deɛ wɔkan (0 sɛ biribiara nni hɔ a). | Waiting for a Twi speaker |
| `close.error.reason` | Choose why it's different. | Yi deɛ enti a ɛnyɛ pɛ. | Waiting for a Twi speaker |
| `close.error.note` | Write what happened. | Kyerɛw deɛ ɛsiiɛ. | Waiting for a Twi speaker |
| `close.error.replaceReason` | Write why you're closing again. | Kyerɛw deɛ enti a woresan ato mu. | Waiting for a Twi speaker |
| `op.dayClose.create` | Day close | Da no to mu | Waiting for a Twi speaker |

## FE13: download records, close the business, Help (part A: settings, download, Help)

FE13 is built in two halves (decided 2 Dec 2026): **part A**, Business settings, Download my records and Help; **part B**, closing the business.

### Business settings

The shop's name, phone and receipt note are typed **once**, in More → Business settings, and every receipt and message uses them. Only the owner can change them; staff see them as plain text. It works offline: the phone sends **only what changed**, compared with what the owner **started from**. So if the owner's other phone changed the return period meanwhile, saving a new name here doesn't undo it. The name at the top of the screens changes after the next sync.

**Ways to pay** switches Cash or MoMo on and off; at least one always stays on. A phone that's offline may still record the one that was switched off. Those records are kept and flagged, never refused.

### Download my records

The owner gets five files that open in Excel or Google Sheets. The **server** makes them, because it has every record; a phone may not. So this needs internet. If the connection drops halfway, the download fails instead of saving half a file.

### Report a problem

Help opens WhatsApp with a message ready: versions, this phone's code, how many records are waiting, and the last error's code and reference. The message is built from a fixed list of fields, so a name, amount, phone number or password can't get into it. The number it writes to is a build setting, `VITE_SUPPORT_WHATSAPP`; without it, the button isn't shown.

### Browser walk-through (FE13 part A)

| Check | Result |
|---|---|
| Settings (owner, staff, offline, the new name after a sync); each CSV opened and "₵" checked; the Help message; 390px; Twi at 360px with 130% text | Waiting: the local backend wasn't running |

### Twi to check (FE13 part A)

| Key | English | Draft Twi | Checked |
|---|---|---|---|
| `settings.title` | Business settings | Adwuma nhyehyɛeɛ | Waiting for a Twi speaker |
| `settings.onReceipts` | On every receipt | Wɔ krataa biara so | Waiting for a Twi speaker |
| `settings.howShopWorks` | How the shop works | Sɛdeɛ shop no yɛ adwuma | Waiting for a Twi speaker |
| `settings.name` | Business name | Adwuma no din | Waiting for a Twi speaker |
| `settings.phone` | Shop phone number | Shop no fon nɔma | Waiting for a Twi speaker |
| `settings.note` | Receipt note | Krataa no so asɛm | Waiting for a Twi speaker |
| `settings.language` | Language for customers | Kasa ma adetɔfoɔ | Waiting for a Twi speaker |
| `settings.waysToPay` | Ways to pay | Akwan a wɔfa so tua | Waiting for a Twi speaker |
| `settings.switchedOff` | Phones that are offline may still record it until they sync. Those records are kept and flagged. | Fon a ɛnni intanɛt so bɛtumi akɔ so akyerɛw kɔsi sɛ wɔbɛ-sync. Wɔkora saa nkyerɛwee no na wɔhyɛ no agyiraeɛ. | Waiting for a Twi speaker |
| `settings.low` | Low-stock warning level | Nneɛma a asua kɔkɔbɔ | Waiting for a Twi speaker |
| `settings.lowHint` | Warn when a size has this many left, or fewer. | Bɔ kɔkɔ sɛ kɛseɛ bi aka sei anaa ɛnnuru saa. | Waiting for a Twi speaker |
| `settings.lowValue` | {n} left | Aka {n} | Waiting for a Twi speaker |
| `settings.days` | Return period | Berɛ a wɔde nneɛma san ba | Waiting for a Twi speaker |
| `settings.daysHint` | How many days a customer has to return something. | Nnafua dodoɔ a adetɔfoɔ wɔ de san de adeɛ ba. | Waiting for a Twi speaker |
| `settings.daysValue.one` | {count} day | Da {count} | Waiting for a Twi speaker |
| `settings.daysValue.other` | {count} days | Nnafua {count} | Waiting for a Twi speaker |
| `settings.limit` | Credit limit for new customers | Ɛka a adetɔfoɔ foforɔ bɛtumi de | Waiting for a Twi speaker |
| `settings.limitHint` | Leave empty for no limit. | Gyae no hunu sɛ wompɛ anohyetoɔ a. | Waiting for a Twi speaker |
| `settings.noLimit` | No limit | Anohyetoɔ biara nni hɔ | Waiting for a Twi speaker |
| `settings.footer` | Every phone in the shop updates after its next sync. Your staff can see these, but only the owner can change them. | Fon biara a ɛwɔ shop no mu bɛsesa wɔ ne sync a ɛdi hɔ akyi. Adwumayɛfoɔ bɛtumi ahunu yeinom, nanso owura no nko ara na ɔbɛtumi asesa. | Waiting for a Twi speaker |
| `settings.save` | Save settings | Kora nhyehyɛeɛ | Waiting for a Twi speaker |
| `settings.saved` | Settings saved. | Wɔakora nhyehyɛeɛ no. | Waiting for a Twi speaker |
| `settings.nothingChanged` | Nothing has changed. | Biribiara nsesaeɛ. | Waiting for a Twi speaker |
| `settings.error.name` | Enter the business name (up to 60 letters). | Kyerɛw adwuma no din (nkyerɛwdeɛ 60 mu). | Waiting for a Twi speaker |
| `settings.error.phone` | Use up to 20 characters. | Fa nkyerɛwdeɛ 20 mu. | Waiting for a Twi speaker |
| `settings.error.note` | Use up to 120 letters. | Fa nkyerɛwdeɛ 120 mu. | Waiting for a Twi speaker |
| `settings.error.methods` | Keep at least one way to pay. | Ma ɔkwan baako pɛ mpo nka hɔ. | Waiting for a Twi speaker |
| `settings.error.low` | Enter a whole number, 0 or more. | Kyerɛw nɔma a ɛyɛ mua, 0 anaa deɛ ɛboro saa. | Waiting for a Twi speaker |
| `settings.error.days` | Enter a whole number from 0 to 365. | Kyerɛw nɔma a ɛyɛ mua firi 0 kɔsi 365. | Waiting for a Twi speaker |
| `records.title` | Download my records | Twe me nkyerɛwee | Waiting for a Twi speaker |
| `records.lead` | Each file opens in Excel or Google Sheets. Keep it safe: it holds your customers and prices. | Fael biara bue wɔ Excel anaa Google Sheets mu. Hwɛ no yie: wo adetɔfoɔ ne wo boɔ wɔ mu. | Waiting for a Twi speaker |
| `records.everything` | Everything | Ne nyinaa | Waiting for a Twi speaker |
| `records.forDates` | For the dates you choose | Nna a woyi | Waiting for a Twi speaker |
| `records.from` | From | Firi | Waiting for a Twi speaker |
| `records.to` | To | Kɔsi | Waiting for a Twi speaker |
| `records.products` | Products and stock | Nneɛma ne deɛ aka | Waiting for a Twi speaker |
| `records.customers` | Customers and balances | Adetɔfoɔ ne wɔn ka | Waiting for a Twi speaker |
| `records.sales` | Sales | Adetɔn | Waiting for a Twi speaker |
| `records.repayments` | Repayments | Ɛka a wɔatua | Waiting for a Twi speaker |
| `records.expenses` | Expenses | Ka a yɛbɔ | Waiting for a Twi speaker |
| `records.done` | Downloaded: {file} | Wɔatwe: {file} | Waiting for a Twi speaker |
| `records.error.dates` | Choose both dates. | Yi nna mmienu no nyinaa. | Waiting for a Twi speaker |
| `records.error.order` | The second date must be after the first. | Ɛsɛ sɛ da a ɛtɔ so mmienu no di kane no akyi. | Waiting for a Twi speaker |
| `records.error.future` | Choose today or earlier. | Yi ɛnnɛ anaa da a atwam. | Waiting for a Twi speaker |
| `records.error.tooLong` | Choose 366 days or fewer. | Yi nnafua 366 anaa deɛ ɛnnuru saa. | Waiting for a Twi speaker |
| `help.title` | Help | Mmoa | Waiting for a Twi speaker |
| `help.report` | Report a problem | Ka ɔhaw bi ho asɛm | Waiting for a Twi speaker |
| `help.reportLead` | Opens WhatsApp with a message ready. It holds details about the app and this phone, never names, amounts or passwords. | Ɛbue WhatsApp a nkra no ayɛ krado. App no ne fon yi ho nsɛm na ɛwɔ mu; edin, sika anaa ahintasɛm nni mu da. | Waiting for a Twi speaker |
| `help.message.start` | {app}: I have a problem. What happened: | {app}: Mewɔ ɔhaw bi. Deɛ ɛsiiɛ: | Waiting for a Twi speaker |
| `help.message.app` | App version: {version} | App version: {version} | Waiting for a Twi speaker |
| `help.message.server` | Server version: {version} | Server version: {version} | Waiting for a Twi speaker |
| `help.message.phone` | Phone code: {code} | Fon code: {code} | Waiting for a Twi speaker |
| `help.message.unsent` | Records waiting: {n} | Nkyerɛwee a ɛretwɛn: {n} | Waiting for a Twi speaker |
| `help.message.error` | Last error: {error} | Mfomsoɔ a ɛtwa toɔ: {error} | Waiting for a Twi speaker |
| `help.message.system` | Phone system: {system} | Fon system: {system} | Waiting for a Twi speaker |
| `help.notSending.question` | My sales aren't sending | Me adetɔn no nkɔ | Waiting for a Twi speaker |
| `help.notSending.answer` | They are safe on this phone and send by themselves when there is internet. To try now, open More → Sync status and tap Sync now. The first try can take a minute. | Ɛwɔ fon yi so dwoodwoo, na ɛbɛkɔ ankasa sɛ intanɛt ba a. Sɛ wopɛ sɛ wosɔ hwɛ seesei a, bue Nkaeɛ → Nkrataa a ɛkɔ na mia Fa kɔ seesei. Deɛ ɛdi kan no bɛtumi agye simma baako. | Waiting for a Twi speaker |
| `help.password.question` | I forgot my password | Me werɛ afiri m'ahintasɛm | Waiting for a Twi speaker |
| `help.password.answer` | On the sign-in screen, tap Forgot password? If you have no email, ask the shop owner to reset it in More → Team. | Wɔ baabi a wohyɛn mu no, mia "Wo werɛ afi wo ahintasɛm?". Sɛ wonni email a, ka kyerɛ shop owura no na ɔnsesa no wɔ Nkaeɛ → Adwumayɛfoɔ mu. | Waiting for a Twi speaker |
| `help.pin.question` | I forgot my PIN | Me werɛ afiri me PIN | Waiting for a Twi speaker |
| `help.pin.answer` | On the PIN screen, tap Forgot PIN and sign in with your password (needs internet). Nothing on this phone is lost. | Wɔ PIN krataafa no so, mia "Wo werɛ afi PIN?" na fa w'ahintasɛm hyɛn mu (ɛhia intanɛt). Biribiara nyera wɔ fon yi so. | Waiting for a Twi speaker |
| `help.notAccepted.question` | A record says "Not accepted" | Nkyerɛwee bi ka sɛ "Wɔannye antom" | Waiting for a Twi speaker |
| `help.notAccepted.answer` | Open More → Sync status and look under Needs attention. It says why, and what to do. The record is kept there until you mark it as seen. | Bue Nkaeɛ → Nkrataa a ɛkɔ na hwɛ "Ɛhia sɛ wohwɛ" ase. Ɛkyerɛ deɛ enti ne deɛ wobɛyɛ. Wɔkora nkyerɛwee no hɔ kɔsi sɛ wobɛka sɛ woahunu. | Waiting for a Twi speaker |
| `help.someoneLeft.question` | Someone left the shop | Obi afiri shop no mu | Waiting for a Twi speaker |
| `help.someoneLeft.answer` | The owner opens More → Team, taps the person and removes them. They can no longer see or record anything; what they already recorded stays. | Owura no bue Nkaeɛ → Adwumayɛfoɔ, mia onipa no na ɔyi no firi mu. Ɔrentumi nhunu na ɔrentumi nkyerɛw hwee bio; deɛ ɔkyerɛɛ dada no da hɔ. | Waiting for a Twi speaker |
| `help.lostPhone.question` | A phone was lost or stolen | Fon bi ayera anaa wɔawia | Waiting for a Twi speaker |
| `help.lostPhone.answer` | From another phone, the owner opens More → Phones and removes it. It is cleared the next time it connects. Records it had already sent are safe. | Fa fon foforɔ: owura no bue Nkaeɛ → Fon ahodoɔ na ɔyi no firi mu. Sɛ ɛnya intanɛt bio a, wɔbɛpepa so. Nkyerɛwee a ɛkɔɔ dada no wɔ hɔ dwoodwoo. | Waiting for a Twi speaker |
