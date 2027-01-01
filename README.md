# Smart Market

A family-first grocery shopping PWA for Azerbaijan.

## MVP scope

- Shared household shopping list
- Add, edit, complete, and remove shopping items
- Realtime updates between household members
- Email magic-link authentication
- AZN-first data model
- Foundation for barcode lookup, receipt OCR, and store price history

## Stack

- Next.js App Router + TypeScript
- Supabase Auth, Postgres, Realtime, and Row Level Security
- Progressive Web App manifest and service worker
- Plain CSS for a lightweight, mobile-first interface

## Requirements

- Node.js 22+
- npm
- A Supabase project

## Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env.local` and add your Supabase project URL and publishable key.

3. In Supabase SQL Editor, review and run `supabase/schema.sql`.

4. In Supabase Dashboard:
   - Enable Email authentication.
   - Add your local and deployed app URLs to Auth URL Configuration.
   - Ensure the `public` schema is exposed to the Data API if your project uses the newer opt-in Data API setting.
   - Keep Row Level Security enabled. Never put a Supabase secret/service-role key in the browser.

5. Start the app:

   ```bash
   npm run dev
   ```

6. Open http://localhost:3000.

## Family setup

The first signed-in user creates a household in the app. The owner can create a single-use invitation link from the shopping screen and send it to the second family member. The link expires after seven days; the invited person signs in with their own email and the invitation is accepted automatically. Only a hash of the invitation token is stored in the database.

## Environment variables

See `.env.example`. Only the Supabase project URL and publishable key belong in the browser environment.

## Security notes

- All household data is protected by Postgres RLS.
- The browser only uses the publishable key.
- Receipt images and OCR are not implemented in this MVP.
- Price observations, product catalog, and barcode tables are schema foundations, not yet exposed in the UI.

## Status

Early MVP scaffold. Not production-ready until the SQL has been reviewed and tested against a real Supabase project, email authentication and redirect URLs have been configured, and the family invitation flow has been exercised with two separate accounts.
