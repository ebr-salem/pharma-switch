---
name: PharmaSwitch
description: Offline-first bilingual Egyptian Pharmacy Management PWA shaped like a modern pharmaceutical folding carton.
colors:
  brand-teal: "#0d9488"
  brand-teal-hover: "#0f766e"
  brand-teal-deep: "#115e59"
  brand-teal-tint: "#f0fdfa"
  brand-teal-mint: "#ccfbf1"
  masthead-navy: "#0b1120"
  ink-navy: "#0f172a"
  daylight-ground: "#eef2f6"
  coated-surface: "#ffffff"
  carton-well: "#f6f8fa"
  rule-border: "#cfd8e3"
  rule-strong: "#b8c4d4"
  ink-muted: "#526277"
  status-emerald: "#047857"
  status-amber: "#b45309"
  status-crimson: "#b91c1c"
typography:
  display:
    fontFamily: "Cairo, system-ui, -apple-system, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 900
    lineHeight: 1
  headline:
    fontFamily: "Cairo, system-ui, -apple-system, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 800
    lineHeight: 1.3
  title:
    fontFamily: "Cairo, system-ui, -apple-system, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 800
    lineHeight: 1.35
  body:
    fontFamily: "Cairo, system-ui, -apple-system, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.5
  stamp:
    fontFamily: "IBM Plex Mono, ui-monospace, SFMono-Regular, monospace"
    fontSize: "0.6875rem"
    fontWeight: 600
    lineHeight: 1.2
rounded:
  xs: "4px"
  sm: "8px"
  md: "12px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "20px"
  xl: "28px"
components:
  button-primary:
    backgroundColor: "{colors.brand-teal}"
    textColor: "{colors.coated-surface}"
    rounded: "{rounded.sm}"
    padding: "10px 16px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.brand-teal-hover}"
  button-secondary:
    backgroundColor: "{colors.coated-surface}"
    textColor: "{colors.ink-navy}"
    rounded: "{rounded.sm}"
    padding: "10px 14px"
    height: "44px"
  button-navy:
    backgroundColor: "{colors.masthead-navy}"
    textColor: "{colors.coated-surface}"
    rounded: "{rounded.sm}"
    padding: "10px 16px"
    height: "44px"
  input-default:
    backgroundColor: "{colors.carton-well}"
    textColor: "{colors.ink-navy}"
    rounded: "{rounded.sm}"
    padding: "10px 14px"
    height: "44px"
  card-carton:
    backgroundColor: "{colors.coated-surface}"
    textColor: "{colors.ink-navy}"
    rounded: "{rounded.md}"
    padding: "16px"
  stamp-chip:
    backgroundColor: "{colors.carton-well}"
    textColor: "{colors.ink-navy}"
    rounded: "{rounded.xs}"
    padding: "2px 6px"
---

# Design System: PharmaSwitch

## Overview

**Creative North Star: "Medicine Carton"**

PharmaSwitch adopts the calm, legible precision of a modern Egyptian pharmaceutical folding carton and package insert. Every working screen is built for independent pharmacists standing under bright daylight or fluorescent counter lights across 12–16 hour shifts — on smartphones down to 320px wide and counter laptops up to 1440px. Crisp coated-board white modules sit directly on a cool clinical daylight ground, anchored by a solid Deep Navy operational masthead and active-invoice header, while PharmaSwitch Teal acts exclusively as the dosage band for active navigation, dispensing units, and primary checkout actions.

This system explicitly rejects generic grey corporate SaaS hospital templates, floating pastel KPI tiles, glassmorphism blur cards, one-sided colored stripes on rounded cards, uppercase tracked kickers, and off-brand indigo or violet status pills. Color carries operational meaning only: selection, primary actions, live sync state, dual-price warnings, and expired-stock blocks.

**Key Characteristics:**
- Coated-board white surfaces (`#ffffff`) framed by crisp `1px` slate-navy rules (`#cfd8e3`) over a cool daylight ground (`#eef2f6`).
- Solid Deep Navy (`#0b1120`) structural headers paired with PharmaSwitch Teal (`#0d9488`) dosage bands on active workspace tabs and unit switchers.
- Tabular `IBM Plex Mono` LTR-isolated carton stamps (`LOT`, `EXP`, barcode, receipt number, date) embedded inline beside `Cairo` Arabic/English prose.
- Strict logical RTL/LTR mirroring (`start`/`end`, `ps`/`pe`, `ms`/`me`, `<bdi dir="ltr">` for mixed `%` strengths and numeric amounts).

## Colors

A restrained, high-contrast daylight palette extracted directly from the official PharmaSwitch brand assets.

### Primary
- **PharmaSwitch Teal** (`#0d9488`): Primary checkout actions, barcode scan button, active Dosage-Band Unit Switcher pills (`Box` / `Strip` / `Pc`), and active tab underline indicator.
- **PharmaSwitch Teal Hover** (`#0f766e`): Hover and press depth for primary actions.
- **Deep Teal Price Ink** (`#115e59`): High-contrast tabular EGP totals, net costs, and active navigation labels on white surfaces.
- **Teal Tint Wash** (`#f0fdfa`): Subtle active tab and in-cart drug highlight ground.
- **Teal Mint Border** (`#ccfbf1`): Soft border pairing for secondary brand pills and lookup highlights.

### Neutral
- **Masthead Navy** (`#0b1120`): Global top masthead rail, Active Sale Invoice header, purchase settlement footer, modal title bars, and Onboarding brand spine.
- **Primary Ink Navy** (`#0f172a`): Trade names, totals, headings, and body ink.
- **Clinical Daylight Ground** (`#eef2f6`): Outer page ground separating coated-board modules without heavy shadows.
- **Coated Surface** (`#ffffff`): Primary work cards, drug cartons, and input focus backgrounds.
- **Carton Flap Well** (`#f6f8fa`): Recessed footers, table headers, input resting fills, and mono stamps.
- **Structural Rule** (`#cfd8e3`): Standard `1px` border framing cards, stamp chips, and hairline `divide-y` rows.
- **Strong Control Border** (`#b8c4d4`): Form controls, secondary buttons, and dashed receipt tear-lines.
- **Muted Slate Ink** (`#526277`): Secondary metadata, active ingredients, timestamps, and resting nav items.

### Semantic State Colors
- **Verified Emerald** (`#047857`): Synced cloud indicator, real net profit, bonus free stock inputs, and active account status.
- **Caution Amber** (`#b45309`): Dual-price shelf conflict strips (`76 / 92 EGP`), near-expiry countdown badges, low-stock notices, and offline simulator active state.
- **Blocked Crimson** (`#b91c1c`): Double-bordered `Expired (Blocked)` stamp seals, void/delete confirmations, and sign-out controls.

### Named Rules
**The Dosage-Band Rule.** PharmaSwitch Teal owns only the active dispensing choice, the active navigation bar indicator, and the primary task button; never spray it as decorative card wallpaper.
**The Clinical Flatness Rule.** State strips, batch rows, and dual-price alerts sit flush inside parent cards separated by `1px` hairline dividers (`divide-y`) — never stack rounded bordered cards inside rounded bordered cards.

## Typography

**Display & UI Font:** `Cairo` (`400`–`900`, system sans fallback) for dual-script Arabic and English legibility at small counter sizes.
**Stamp & Code Font:** `IBM Plex Mono` (`500`–`700`, monospace fallback) with `font-variant-numeric: tabular-nums` and `direction: ltr; unicode-bidi: isolate` for batch numbers, expiry dates, EAN/GS1 barcodes, receipt numbers, and keyboard keycaps.

### Hierarchy
- **Display Total** (`900`, `30px`, line-height `1`, tabular): Active invoice net total (`252 EGP`) standing boldly above the primary cash CTA.
- **Headline** (`800`, `20px`–`24px`, line-height `1.3`): Page titles (`Daily Pharmacy Summary`) and Onboarding spine headline.
- **Title** (`800`, `14px`–`16px`, line-height `1.35`): Drug trade names, modal headers, and card section titles.
- **Body / Controls** (`600`–`700`, `13px`–`14px`, line-height `1.5`): Form inputs, active ingredients, buttons, and helper text.
- **Stamp / Metadata** (`600`, `11px`, line-height `1.2`, mono LTR): `LOT PN-2409`, `EXP 2027-05`, `6221031005524`, `F2`, `F9`, and ISO dates.

### Named Rules
**The BiDi Isolation Rule.** Every barcode, batch lot, expiry date, receipt code, percentage inside mixed Arabic drug names (`<bdi dir="ltr">2%</bdi>`), and currency split chip isolates its directional run so RTL and LTR never invert characters or truncate the start of a pharmacy name.

## Layout

- **Global Shell:** Sticky two-tier header (`Masthead Navy` bar + `md+` horizontal Dosage-Band tab rail with `3px` active teal bar) and fixed `<md` thumb-zone bottom bar fitting up to 5 role-filtered tabs down to `320px`.
- **Breakpoints:** Mobile-first `320px`–`767px` single-column stacks, tablet `768px`–`1023px` grids, desktop `1024px`–`1440px` (`max-w-7xl` on `POS` and shell, `max-w-6xl` on `Purchases`/`Inventory`/`Dashboard`, `max-w-5xl` on `Settings`/`Onboarding`).
- **POS Split:** `lg:grid-cols-12` (`7` columns drug carton grid + scan bar, `5` columns sticky Active Sale Invoice with `lg:top-[116px]`).
- **Inventory Ledger:** Full-width medicine carton cards with full-width horizontal multi-column `divide-y` batch rows (`LOT`/`EXP` stamps, sale price, cost price if authorized, quantity, and `Count` button).
- **Spacing Rhythm:** `12px`–`20px` outer padding, `12px`–`16px` grid gutters, `14px`–`16px` card inner padding, minimum `44px` primary touch targets, and `bottom-[76px]` clearance for the mobile floating checkout bar above the bottom navigation rail.

## Elevation & Depth

PharmaSwitch is primarily flat with crisp `1px` borders and minimal structural shadows reserved for layers that sit above scrolling work surfaces.

**Shadow Vocabulary**
- `ps-card`: `0 1px 2px rgba(11, 17, 32, 0.05)` — subtle grounding lift on coated-board cards.
- `ps-elevated`: `0 8px 20px -6px rgba(11, 17, 32, 0.12), 0 2px 4px -1px rgba(11, 17, 32, 0.05)` — sticky Active Sale Invoice, floating mobile checkout bar, shift lock card, and autocomplete dropdowns.
- `ps-modal`: `0 24px 48px -12px rgba(11, 17, 32, 0.28), 0 4px 12px -2px rgba(11, 17, 32, 0.12)` — bottom-sheet and centered modal dialogs over a solid `75%` Deep Navy scrim (`bg-ps-dark/75`).

## Shapes

- **Cards & Modals:** Gently structured `12px` radius (`rounded-xl`) mimicking die-cut folding carton corners without pill softness.
- **Buttons, Inputs & Inner Strips:** Crisp `8px` radius (`rounded-lg`).
- **Stamps, Keycaps & State Seals:** Tight `4px` radius (`rounded`) for an authentic stamped-ink carton label feel.
- **Borders:** Universal `1px solid #cfd8e3` structural hairlines; `2px solid #b91c1c` reserved exclusively for the `Expired (Blocked)` double-sealed warning stamp; `1px dashed #b8c4d4` perforation tear-line separating invoice discount from final total due.

## Components

- **Primary Action Button (`.ps-btn-primary`):** Solid PharmaSwitch Teal (`#0d9488`) with white bold text, `8px` radius, `44px` minimum height, darkens to `#0f766e` on hover and `#115e59` on active press; pairs with an embedded `F9` keycap on desktop cash checkout.
- **Secondary Action Button (`.ps-btn-secondary`):** Coated white (`#ffffff`), `1px` `#b8c4d4` border, Deep Navy text, `8px` radius, `44px` height; shifts to `#f6f8fa` on hover.
- **Navy Action Button (`.ps-btn-navy`):** Solid Masthead Navy (`#0b1120`) for barcode lookup, split digital payment, and export backup actions.
- **Carton Stamp (`.ps-stamp` / `.ps-stamp-dark`):** Mono LTR isolated `4px`-radius bordered tag (`#f6f8fa` with `#cfd8e3` border, or `#1e293b` on dark headers) for `LOT`, `EXP`, barcodes, receipt IDs, ISO dates, and `F2`/`F9` keycaps.
- **Dosage-Band Unit Switcher:** Segmented `Box` / `Strip` / `Pc` control inside `#f6f8fa` well; selected unit locks into solid `#0d9488` teal with white tabular unit price.
- **Expired Block Seal:** High-contrast crimson-bordered stamp (`2px solid #b91c1c`, inner inset outline, `#fee2e2` ground) signaling auto-blocked expired stock.
- **Coated-Board Card (`.ps-card`):** White `#ffffff` module with `1px` `#cfd8e3` border, `12px` radius, and flat `divide-y` internal rows.
- **Form Input & Select (`.ps-input` / `.ps-select`):** `#f6f8fa` resting fill, `1px` `#b8c4d4` border, `8px` radius, `44px` minimum height, switching to white ground with `#0d9488` focus border and `2px` soft teal focus ring.

## Do's and Don'ts

### Do:
- **Do** use logical CSS direction classes (`start`, `end`, `ps`, `pe`, `ms`, `me`, `text-start`, `text-end`, `border-s`) on every new control, icon, and list row.
- **Do** isolate mixed-direction tokens (`LOT`, `EXP`, EAN barcodes, receipt numbers, ISO dates, and `<bdi dir="ltr">2%</bdi>`) with LTR isolation and tabular numerals.
- **Do** format large EGP amounts with thousands separators (`5,270`, `5,953.79`, `8,142`) and locale-matched stock labels (`5 boxes` in EN, `5 علب` in AR).
- **Do** maintain at least `44px` touch height for primary counter actions and clear daylight spacing between floating mobile bars and the fixed bottom nav.
- **Do** use flat hairline `divide-y` rows and full-bleed tinted strips inside cards for batches, team sales, and expiry alerts.

### Don't:
- **Don't** place one-sided colored accent bars (`h-1 bg-*` or `border-l-4`) on rounded KPI or medicine cards.
- **Don't** nest rounded bordered cards inside other rounded bordered cards.
- **Don't** introduce off-brand `indigo`, `violet`, `purple`, or `fuchsia` badges or glassmorphism `backdrop-blur` overlays.
- **Don't** place uppercase tracked kicker labels above section headings.
- **Don't** distort, crop unpredictably, or replace official PharmaSwitch assets under `apps/web/public/brand/`.
