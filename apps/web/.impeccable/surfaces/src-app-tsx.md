---
version: 1
slug: "src-app-tsx"
primary_target: "src/App.tsx"
related_targets: ["src/presentation/layout/AppShell.tsx","src/presentation/pages/OnboardingPage.tsx","src/presentation/pages/PosPage.tsx","src/presentation/pages/PurchasesPage.tsx","src/presentation/pages/InventoryPage.tsx","src/presentation/pages/DashboardPage.tsx","src/presentation/pages/SettingsAuditPage.tsx"]
---

# PharmaSwitch — Full Existing Application Surface Brief

- **Scope:** Full existing web PWA redesign (`apps/web/src`: `App.tsx`, `AppShell.tsx` + Shift Lock Screen, `OnboardingPage.tsx`, `PosPage.tsx`, `PurchasesPage.tsx`, `InventoryPage.tsx`, `DashboardPage.tsx`, `SettingsAuditPage.tsx`, `CameraScannerModal.tsx`, `SmartMedicineLookupBar.tsx`, `EgyptianPhoneInput.tsx`, and `components/team/*`). Zero new pages or routes.
- **Mode:** `operate` (code-led; `OnboardingPage` serves entry/activation in the same committed visual world).
- **Audience & Job:** Independent Egyptian pharmacists, owners, and counter assistants running fast counter sales, fractional box/strip/piece dispensing, FEFO & dual-price batch checks, supplier bonus net-cost invoices, central catalog inventory lookup, and daily financial/team accountability across 320px–1440px in Arabic (`ar` RTL) and English (`en` LTR).
- **Signature Move:** *Dosage-Band Unit Switcher & Stamped FEFO Lot/Expiry Strip* — unit pills (`علبة / شريط / قرص`) and active navigation tabs lock with a crisp PharmaSwitch Teal dosage band while batch, barcode, receipt, and expiry metadata sit in bordered tabular `IBM Plex Mono` stamps like the side flap of an Egyptian medicine carton.

## Direction contract

- **THESIS:** PharmaSwitch operates with the crisp typographic precision of a modern Egyptian pharmaceutical folding carton — coated-board white surfaces, a solid Deep Navy structural masthead and invoice rail, and a bold PharmaSwitch Teal dosage band — refusing generic grey SaaS hospital templates, floating pastel KPI tiles, and off-brand indigo or violet pills.
- **OWN-WORLD:** Cool clinical daylight ground (`#eef2f6`), coated-board white work modules (`#ffffff`) framed by crisp `1px` slate-navy rules (`#cbd5e1` / `#dde4ec`), solid Deep Navy (`#0b1120`) operational masthead and active-invoice headers, PharmaSwitch Teal (`#0d9488` primary, `#0f766e` hover, `#115e59` deep price ink, `#f0fdfa` wash, `#ccfbf1` border) active dosage bands and primary actions, `Cairo` for dual-script Arabic/English hierarchy paired with tabular `IBM Plex Mono` lot/expiry/barcode stamps, and disciplined emerald/amber/crimson state strips.
- **STORY:** An Egyptian pharmacist or staff member opens PharmaSwitch under bright counter lighting on a smartphone or laptop, identifies every drug trade name, active ingredient, tabular EGP price, FEFO expiry stamp, and dual-price shelf warning at a glance, toggles box/strip/piece units in one tap, settles cash or split InstaPay/Wallet payments immediately, and trusts live offline/sync state without modal clutter.
- **FIRST VIEWPORT:** Inside the workspace (`AppShell` + `PosPage`), a solid Deep Navy masthead (`#0b1120`) anchors the official PharmaSwitch wordmark, active pharmacy/shift pharmacist pill, live sync badge, bilingual `EN / عربي` toggle, and shift lock above a dosage-banded tab rail; directly below sit the scanner-ready search + camera barcode bar, pinned fast-mover rack, scannable 2-column drug carton grid, and sticky Deep-Navy-headed Active Sale Invoice featuring the Dosage-Band Unit Switcher, Stamped FEFO strip, and 1-tap `تحصيل نقدي` primary CTA above the fold (with an asymmetric Deep Navy brand-proof + coated-board 4-mode entry split on `OnboardingPage`).
- **FORM:** Grounded candidate 1 of 7 ("Medicine Carton" — Modern Egyptian Pharmaceutical Folding Carton & Insert System, chosen via IMPECCABLE'S PICK), seed:827ef67f9ba981fb.
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
