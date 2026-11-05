# Dip'N'Dive POS

Billing counter app for **Dip'N'Dive, Hosur**. It runs in the browser on a laptop, tablet or a cheap Android phone, can be installed to the home screen, and keeps billing when the internet drops.

- **Fast billing.** Tap items or type to search. Steamed/Fried and Quarter/Half/Full sizes are one tap each. Add-ons like cheese slice are chips on the order line.
- **One scrolling menu.** All categories in one list: the category bar follows you as you scroll, and tapping a category glides straight to it.
- **Smooth motion**: a "+1" flies into the order, totals roll, rows slide in and out, sliding tab indicators, springy sheets and dialogs. Built on transform/opacity only so it stays smooth on cheap phones, and switched off automatically when the phone's "reduce motion" setting is on.
- **Token numbers** on every bill for the self-service counter.
- **Print**: browser print for USB/Wi-Fi printers, or **RawBT** for Bluetooth thermal printers on Android. 58 mm and 80 mm paper.
- **WhatsApp bill** through click-to-chat (`wa.me`). No API key, no cost.
- **Parcel & delivery charges**: on Parcel and Delivery orders every item adds its own charge for each one sold: ₹10 by default, ₹50 for Paanai Chicken. Set it per item in **Menu → edit item → Parcel / delivery charge**; new items start with their category's usual amount. Delivery orders are charged at least **₹50** in total (change it in Settings → Minimum delivery charge). Settings also has an optional fixed extra per parcel or delivery order (0 by default).
- **Cash change calculator**, and a **UPI QR** with the amount already filled in.
- **Hold orders**, discounts in ₹ or %, optional tax.
- **Bills history**: reprint, resend on WhatsApp, cancel (admin only).
- **Reports**: sales, payment split, busy hours, item and category sales, CSV export.
- **Menu editor**: cashiers can mark items sold out; admins edit prices.
- **Works offline.** Bills are saved on the device first and upload when the connection comes back.
- **Small database.** Bills are stored as compact rows with no images. Old bills are folded into daily totals.

The whole app is about 31 KB of gzipped JavaScript. It talks to Supabase with plain `fetch` and does not use the Supabase SDK.

---

## 1. Set up Supabase (about 5 minutes)

1. Create a free project at [supabase.com](https://supabase.com).
2. **SQL Editor → New query**: paste all of [`supabase/setup.sql`](supabase/setup.sql) and click **Run**. This creates the tables, security rules and reports, and loads all 97 menu items in one go.
3. (Later, if needed) [`schema.sql`](supabase/schema.sql) re-applies only the structure without touching your menu; [`seed_menu.sql`](supabase/seed_menu.sql) resets the menu to the printed cards.
4. **Authentication → Sign In / Providers → Email**: turn **off** "Allow new users to sign up". This way only people you create can sign in.
5. **Authentication → Users → Add user → Create new user**: add the owner's email and a password. Tick "Auto confirm user".
6. **Project Settings → API** (or the **Connect** button): copy the **Project URL** and the **anon / publishable key**.

> Never put the `service_role` or secret key in this app. The anon key is safe in the browser because row-level security protects every table.

### Staff and roles

- The **first account to sign in becomes Admin**, so sign in with the owner's account first.
- For each cashier, create a user in Supabase (step 5). After their first sign-in, they appear under **Settings → Staff** as "No access". Set them to **Cashier**.
- **Cashier**: billing, bills list, reprint, WhatsApp, and marking items sold out.
- **Admin**: everything above, plus reports, menu and price editing, shop settings, cancelling bills, and managing staff.

## 2. Deploy on Vercel

1. Push this repo to GitHub, then go to **Vercel → Add New → Project** and import it. Vercel detects Vite.
2. The Supabase URL and anon key are already in the committed [`.env`](.env), so no environment variables are needed. To point a deployment at a different project, add these under **Environment Variables**; they override `.env`:

   | Name | Value |
   |---|---|
   | `VITE_SUPABASE_URL` | `https://xxxx.supabase.co` |
   | `VITE_SUPABASE_ANON_KEY` | the anon / publishable key |

3. Click **Deploy**. If you change these values later, redeploy, because they are built into the app.

To run it locally (uses the project in `.env`; put overrides in `.env.local`):

```bash
npm install
npm run dev
```

## 3. Set up each device

Open **Settings → This device** on each phone, tablet or laptop:

- **Bill numbers** look like `A-1042`. Each phone or laptop gets its own letter automatically (A, B, C…), so two devices never produce the same number. Nothing to set up.
- **Printer**:
  - **Browser print**: for a laptop with a USB/Wi-Fi receipt printer. Set the printer's paper size to 58 or 80 mm and margins to none.
  - **RawBT (Android Bluetooth)**: install the free [RawBT](https://play.google.com/store/apps/details?id=ru.a402d.rawbtprinter) app, pair your Bluetooth thermal printer inside RawBT once, then pick this option. Bills print in one tap.
- **Paper width**: 58 mm (2 inch) or 80 mm (3 inch).
- Tap **Print a test bill** to check alignment.

To install it like an app (PWA) with the Dip'N'Dive logo as its icon:

- **Android / Chrome**: open the site, then menu → **Install app** (or **Add to Home screen**).
- **iPhone / iPad**: open it in Safari, tap **Share → Add to Home Screen**.
- **Windows / Mac (Chrome or Edge)**: click the install icon in the address bar.

It opens full screen without browser bars and keeps working offline.

## 4. Shop settings (admin)

**Settings → Shop & bill**: name, address, phone, GSTIN, footer and Instagram handle, which all appear on bills and WhatsApp messages. **Charges & payments**: parcel and delivery charges, tax %, and your **UPI ID** for the scan-to-pay QR.

## Daily use

| Action | Touch | Keyboard |
|---|---|---|
| Add item | tap tile | type to search, `Enter` adds the first match |
| Change quantity | − / + on the line | click the number and type |
| Charge | **Charge** button | `F9` or `Ctrl+Enter` |
| Save & print | **Save & print** | `Enter` |
| Next customer | **New order** | `Enter` |

The status dot in the sidebar (or top bar on phones) shows **Synced**, **n uploading** or **Offline**. Bills made offline stay on the device and upload by themselves. If you sign out with bills still waiting, they are not lost; they upload after the next sign-in.

## How storage stays small

Supabase's free plan gives a 500 MB database. This app:

- stores no images. The logo is part of the website, not the database.
- stores each bill as one row of roughly 300–600 bytes: short keys, item names, no customer table.
- runs `maintain()` once a day. Bills older than **7 days** (change this under Settings → Auto-delete bills after) are rolled into one `daily_sales` row and a few `daily_items` rows per day, then deleted. Those totals are never deleted, so **Reports → This year / Last year / All time** show month-by-month sales, items sold and payment splits for as far back as you have data.

Even at 400 bills a day, the database stays at a few tens of MB. **Settings → Storage** shows current usage and has a **Compact now** button.

Optional: to run the clean-up every night even if nobody opens the app, enable **pg_cron** (Database → Extensions) and run:

```sql
select cron.schedule('dnd-maintain', '30 21 * * *', 'select public.maintain_core()');
```

## Project layout

```
supabase/schema.sql      tables, row-level security, roles, reports, pruning
supabase/seed_menu.sql   the full menu from the menu cards
src/lib/api.js           tiny Supabase client (auth + REST)
src/lib/bills.js         bill numbering, offline outbox, sync
src/lib/cart.js          order maths: add-ons, parcel / delivery charges, discount, tax, round-off
src/lib/receipt.js       receipt as HTML, ESC/POS (RawBT) and WhatsApp text
src/screens/*            Billing, Bills, Reports, Menu, Settings
src/sw.template.js       offline service worker (generated into dist/sw.js)
```
