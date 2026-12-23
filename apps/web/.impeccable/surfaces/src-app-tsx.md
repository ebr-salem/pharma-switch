---
version: 1
slug: "src-app-tsx"
primary_target: "src/App.tsx"
related_targets: ["src/presentation/layout/AppShell.tsx","src/presentation/pages/OnboardingPage.tsx","src/presentation/pages/PosPage.tsx","src/presentation/pages/PurchasesPage.tsx","src/presentation/pages/InventoryPage.tsx","src/presentation/pages/DashboardPage.tsx","src/presentation/pages/SettingsAuditPage.tsx"]
---

# PharmaSwitch — Full Existing Application Surface Brief

- **Scope:** Full existing web PWA redesign (`apps/web/src`: `App.tsx`, `AppShell.tsx` + Shift Lock Screen, `OnboardingPage.tsx`, `PosPage.tsx`, `PurchasesPage.tsx`, `InventoryPage.tsx`, `DashboardPage.tsx`, `SettingsAuditPage.tsx`, `CameraScannerModal.tsx`, `SmartMedicineLookupBar.tsx`, `EgyptianPhoneInput.tsx`, `InvoiceDetailsModal.tsx`, `ActionControls.tsx`, and `components/team/*`). Zero new pages, routes, or backend changes.
- **Mode:** `operate` (code-led replacement world).
- **Audience & Job:** Independent Egyptian pharmacists, owners, and counter assistants running fast counter sales, fractional box/strip/piece dispensing, FEFO & dual-price batch checks, supplier bonus net-cost invoices, central catalog inventory lookup, and daily financial/team accountability across 320px–1440px in Arabic (`ar` RTL) and English (`en` LTR).
- **Signature Move:** *Inline Dosage-Band Control & Ruled Dispensary Ledger* — operational inventories, supplier lists, and POS pick-lists live in flat hairline-ruled tables and lists on warm-bordered white planes (never stacked floating boxes), paired with crisp mono LTR `LOT` / `EXP` / barcode stamps and a restrained Deep Apothecary Pine active indicator for dispensing units (`علبة / شريط / قرص`).

## Direction contract

- **THESIS:** PharmaSwitch operates like a calm, precision Cairo apothecary counter and ruled dispensary ledger — warm limestone canvas, crisp white operational surfaces divided by `1px` warm-stone hairlines, deep ink typography, and one restrained Deep Apothecary Pine brand color — refusing stereotypical hospital cyan/white SaaS templates, pervasive dark headers, rounded-square icon-tile KPI cards, and bold-everywhere typography.
- **OWN-WORLD:** Warm Limestone ground (`#f6f5f0`), pure white work surfaces (`#ffffff`) and subtle recessed wells (`#efede7`) framed by `1px` warm-stone hairlines (`#e2dfd7` / `#c9c5ba`), primary ink (`#182024`), secondary ink (`#4c585e`), muted metadata (`#6b757a`), Deep Apothecary Pine (`#115e59` primary, `#0f4f4a` hover, `#eef6f5` selection wash, `#b7d5d2` border) strictly for primary actions, active navigation/unit selection, and focus states, `Readex Pro` for unified Arabic/English clarity paired with tabular `JetBrains Mono` codes/stamps, and disciplined semantic emerald/ochre/crimson/slate-blue states only where operationally meaningful.
- **STORY:** An Egyptian pharmacist works behind a bright counter on a phone or desktop, scans or searches a medicine in seconds, reads trade names, stock levels, tabular EGP prices, expiry dates, and dual-price warnings without visual noise, switches dispensing units in one tap, completes sales and purchase invoices smoothly, and relies on clear offline/sync feedback without modal clutter.
- **FIRST VIEWPORT:** A single unified 60px light top bar (`bg-surface border-b border-border`) holds the official PharmaSwitch wordmark, pharmacy name, inline role-filtered navigation tabs with a `2px` Pine underline, sync indicator dot, staff switcher, and shift lock (`52px` top + `60px` bottom bar on mobile). Directly below on `PosPage`, a dedicated `SearchInput` (`F2`) with camera barcode and invoices actions sits above the inline pinned fast-movers strip, a unified hairline-ruled quick-pick list, and a clean light-header sticky Active Sale Invoice with the Dosage-Band Unit Switcher, `LOT`/`EXP` stamps, tabular `28px` Total Due, and one dominant `48px` primary cash CTA.
- **FORM:** Replacement world ("Warm Limestone Dispensary" — calm ruled dispensary ledger replacing the incumbent dark-header cool-blue carton skin), seed:02f2847e9ec714a4.
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
