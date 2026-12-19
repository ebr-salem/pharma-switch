# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary users are independent Egyptian pharmacists, pharmacy owners, and counter staff running small and medium-sized pharmacies in Egyptian villages, rural areas, and neighborhood streets. Many work 12–16 hour shifts under bright daylight and fluorescent counter lights, frequently rely on smartphones (320px–375px) as well as tablets (768px) and counter laptops (1024px–1440px), handle time-pressured customer queues, may have limited technical experience, and work over slow or intermittent internet connections.

Secondary users are pharmacy Admins and Staff operating under delegated role-based permissions (`OWNER`, `ADMIN`, `STAFF` with per-member overrides) and shared-counter terminal shift locking.

## Product Purpose

PharmaSwitch helps everyday Egyptian pharmacists run their daily pharmacy operations with speed, accuracy, and financial clarity — managing medicines and batches, recording sales quickly, calculating true net purchase costs after discounts and bonus boxes, tracking supplier debts, preventing expired-stock sales, avoiding shortages, recording daily expenses, and monitoring staff sales accountability, even offline.

## Positioning

Purpose-built for real Egyptian pharmacy economics and counter workflows rather than generic corporate ERP software: offline-first IndexedDB/Dexie execution with two-way real-time SSE sync, box/strip/piece unit fractioning (`علبة / شريط / قرص`), automatic FEFO batch selection with two-price shelf conflict resolution ("أزمة التسعيرتين"), live bonus-box net-cost math on supplier invoices, GS1/2D barcode parsing, and central Egyptian medicine catalog lookup.

## Operating Context

- Bright daylight / fluorescent pharmacy counter lighting across 12–16 hour shifts.
- Bilingual Egyptian Arabic (`ar`, RTL primary) and English (`en`, LTR secondary) UI with mixed Arabic/English drug names, active ingredients, EAN/GS1 barcodes, tabular EGP prices, and Egyptian mobile numbers.
- Hardware USB/Bluetooth barcode scanners (`data-scanner-ready`), mobile camera scanning (`CameraScannerModal`), instant cash and split electronic payments (`Cash`, `InstaPay`, `Wallet`, `Card`), and WhatsApp/phone supplier coordination.
- Five existing application workspaces behind `AppShell` (plus Shift Lock Screen) and four onboarding modes on `OnboardingPage` (`demo`, `register`, `login`, `invite`).

## Capabilities and Constraints

- Redesign scope is strictly limited to existing pages, modals, and shared components (`OnboardingPage`, `AppShell`, `PosPage`, `PurchasesPage`, `InventoryPage`, `DashboardPage`, `SettingsAuditPage`, `CameraScannerModal`, `SmartMedicineLookupBar`, `EgyptianPhoneInput`, and `components/team/*`). No new pages or routes may be added.
- Preserve 100% of existing business logic, API contracts, database schemas, Dexie offline transactions, two-way SSE sync, RBAC permissions, keyboard shortcuts (`F2`, `F9`), barcode scanning, central catalog lookup, and bilingual `ar`/`en` localization.
- Must remain responsive with zero horizontal overflow across `320px`, `375px`, `768px`, `1024px`, and `1440px` in both RTL (`ar`) and LTR (`en`).

## Brand Commitments

- Official product name: **PharmaSwitch**.
- Official brand assets in `apps/web/public/brand/`: `logo-mark.png`, `logo-wordmark-light.png`, `logo-wordmark-dark.png`, `logo-wordmark-teal.png`, `icon-dark-512.png`, `icon-teal-512.png`, plus `apps/web/public/apple-touch-icon.png`. Assets must not be distorted, redrawn, or replaced.
- Core brand colors from official assets: Brand Teal `#0d9488` (deep `#0f766e` / `#115e59`, tint `#f0fdfa`, mint `#ccfbf1`) and Brand Deep Navy `#0b1120` / `#0f172a`.
- Confirmed counter lighting preference: Crisp daylight light ground with Deep Navy and PharmaSwitch Teal for high contrast and rapid legibility on both mobile and counter screens.

## Evidence on Hand

- Existing working monorepo (`apps/web`, `apps/api`, `packages/shared-domain`) running live via Docker Compose on `http://127.0.0.1:3002`.
- Real Egyptian medicine catalog dataset (`apps/api/data/eg_drugs_catalog.json.gz` with attribution in `apps/api/data/ATTRIBUTION.md`) and demo seed pharmacy inside the app.
- No customer testimonials, external benchmarks, or commercial pricing claims exist; do not invent any.

## Product Principles

1. **Speed at the Counter:** Primary sale, scan, and unit-fractioning actions must be unmistakable and reachable by thumb or keyboard shortcut without modal hunting.
2. **Clarity Under Pressure:** Trade names, quantities, tabular EGP prices, expiry dates, and two-price warnings must scan cleanly at arm's length and on 320px phones.
3. **Practical Egyptian Terminology:** Use familiar everyday Egyptian pharmacy Arabic and crisp English equivalents without corporate jargon.
4. **Offline & Error Resilience:** Sync state, expired-stock blocks, and validation messages must stay unmistakable and trustworthy regardless of connectivity.
5. **One Coherent System:** Every existing page, modal, table, and shift-lock view belongs to the same PharmaSwitch visual language.

## Accessibility & Inclusion

- High-contrast text and controls suitable for bright counters and small Android screens.
- Minimum ~40–44px interactive touch targets for busy counter hands and phones.
- Proper `dir="rtl"` / `dir="ltr"` mirroring with isolated LTR spans for barcodes, receipt numbers, phone numbers, dates, and PIN codes.
- Keyboard focus visibility (`:focus-visible`) and `prefers-reduced-motion` compliance.
