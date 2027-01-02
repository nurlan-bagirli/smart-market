# Smart Market Pro

Azərbaycan ailələri üçün ortaq alış-veriş, çek, qiymət və büdcə PWA-sı.

- Günlük, ortaq siyahılar və tarixçə; ağıllı mətn girişi (məsələn, `un 0,5 kq`, `un 0.5kg`, `çörək 1 ədəd`), məhsul adı, miqdar, vahid və qiymət.
- E-poçt magic link, ailə seçimi, birdəfəlik dəvət və realtime sinxronizasiya.
- Barkod kataloq axtarışı, mağaza qiymət tarixçəsi, müqayisə və qiymət hədəfləri. Hər siyahı sətrində ayrıca barkod/QR və qiymət etiketi OCR oxuyucusu; məbləğ yalnız istifadəçi təsdiqindən sonra yazılır.
- Cihazda OCR, çəkili məhsullar, əl ilə düzəliş və atomik çek saxlanması.
- İnventar, son istifadə tarixi, aylıq büdcə, yemək planı, tətbiqdaxili xatırlatmalar.
- Ay üzrə xərc analitikası, büdcə göstəricisi və təhlükəsiz CSV ixracı.

## Development

Use Node.js 22.18+ and npm. Install with `npm ci`. Copy `.env.example` to `.env.local` and supply only the Supabase URL and publishable key. Run `npm run dev` and visit localhost:3000.

## Database setup / upgrade

For a **new** Supabase project, run `supabase/schema.sql` followed by **all** files in `supabase/migrations/` in filename order. Add `smart_market` (not `smart_market_private`) to the exposed schemas in Data API settings and configure allowed auth redirect URLs, including the GitHub Pages subpath if used.

For an existing installation, back up the database, check which migrations are already present, and review/apply the new `202701020003_pro_integrity.sql` migration **before** deploying this frontend. It does not delete existing data; if legacy duplicate household/day lists exist, the migration stops rather than discarding them. The migration adds the atomic `save_receipt` RPC and reconciles missing schema definitions. Receipt and old shopping-list deletion use the existing cascading foreign keys in a single SQL statement. Do not deploy the new frontend before the RPC is available.

Never expose a service-role or secret key. RLS stays enabled. Do not expose the private schema. Test with two separate households and with two members of one household before merging/deploying.

## Verification

```sh
npm ci
npm test
npm run typecheck
npm run lint
npm run build
```

The GitHub Actions deployment builds the static export with `NEXT_PUBLIC_BASE_PATH=/smart-market`. Price monitoring uses only the observations that household members recorded; it is not live retailer data or push notifications. OCR runs on-device with same-origin worker and bundled language models prepared during build, without a third-party model CDN dependency. OCR is assisted entry, not guaranteed accuracy: review names, quantities, and totals before saving. Manual expenses and receipts should not double count a purchase.

## Smoke test

1. Sign in with email and verify a new household creates today's list; add a weighted item with price and edit it.
2. In a second family session verify updates, view history, and verify historic items cannot be changed.
3. Save a receipt with at least one manual/OCR line; simulate a rejected row in a test database and verify no receipt remains. Delete a test receipt and verify its items cascade.
4. Record two store prices and confirm the comparison and a target. Verify monthly totals and CSV with a December/January boundary.
5. Test camera permission denial and closing the scanner; ensure typed fallback works.
6. Check narrow mobile and desktop views, then verify deployed subpath invitation and sign-in redirects.
