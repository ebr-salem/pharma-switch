---
name: PharmaSwitch
description: Calm, high-contrast bilingual Egyptian Pharmacy Management PWA inspired by a warm limestone dispensary counter.
colors:
  primary-pine: "#115e59"
  primary-pine-hover: "#0f4f4a"
  primary-pine-active: "#0c3f3b"
  primary-pine-soft: "#eef6f5"
  primary-pine-border: "#b7d5d2"
  secondary-charcoal: "#2c3a40"
  accent-ochre: "#b45309"
  ground-limestone: "#f6f5f0"
  surface-white: "#ffffff"
  surface-subtle: "#efede7"
  border-hairline: "#e2dfd7"
  border-strong: "#c9c5ba"
  ink-primary: "#182024"
  ink-secondary: "#4c585e"
  ink-muted: "#6b757a"
  status-success: "#166534"
  status-warning: "#9a4a0a"
  status-danger: "#b91c1c"
  status-info: "#1e4e79"
typography:
  display:
    fontFamily: "Readex Pro, system-ui, -apple-system, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 700
    lineHeight: 1.1
  page-title:
    fontFamily: "Readex Pro, system-ui, -apple-system, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 600
    lineHeight: 1.3
  section-title:
    fontFamily: "Readex Pro, system-ui, -apple-system, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.35
  item-title:
    fontFamily: "Readex Pro, system-ui, -apple-system, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
    lineHeight: 1.4
  body:
    fontFamily: "Readex Pro, system-ui, -apple-system, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.55
  label:
    fontFamily: "Readex Pro, system-ui, -apple-system, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 500
    lineHeight: 1.35
  caption:
    fontFamily: "Readex Pro, system-ui, -apple-system, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.35
  stamp:
    fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, monospace"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.3
rounded:
  xs: "4px"
  sm: "8px"
  md: "10px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  2xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.primary-pine}"
    textColor: "{colors.surface-white}"
    rounded: "{rounded.sm}"
    padding: "8px 16px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.primary-pine-hover}"
  button-secondary:
    backgroundColor: "{colors.surface-white}"
    textColor: "{colors.ink-primary}"
    rounded: "{rounded.sm}"
    padding: "8px 14px"
    height: "44px"
  input-default:
    backgroundColor: "{colors.surface-white}"
    textColor: "{colors.ink-primary}"
    rounded: "{rounded.sm}"
    padding: "8px 14px"
    height: "44px"
  panel-surface:
    backgroundColor: "{colors.surface-white}"
    textColor: "{colors.ink-primary}"
    rounded: "{rounded.md}"
    padding: "16px"
  stamp-chip:
    backgroundColor: "{colors.surface-subtle}"
    textColor: "{colors.ink-secondary}"
    rounded: "{rounded.xs}"
    padding: "2px 6px"
---

# Design System: PharmaSwitch

## Overview

**Creative North Star: "Warm Limestone Dispensary"**

PharmaSwitch is designed as a calm, practical operational tool inspired by a modern Cairo apothecary counter and a ruled dispensary ledger. Independent pharmacists in Egypt work long shifts under bright daylight and fluorescent lights, switching rapidly between customers, medicines, payments, and inventory on phones and modest laptops. Rather than shouting with dark navy headers, bright cyan accents, and stacks of floating cards, PharmaSwitch places crisp white operational planes on a warm limestone ground (`#f6f5f0`), separated by fine warm-stone hairlines (`#e2dfd7`), anchored by Deep Apothecary Pine (`#115e59`) strictly for primary actions, active navigation/unit selection, and focus states.

This system intentionally eliminates generic SaaS admin clichés: repeated icon-tile KPI cards, nested rounded boxes, heavy dark headers on every panel and dialog, colored side-stripe borders, gradients, glassmorphism blur, micro-text below `12px`, and bold-everywhere typography.

**Key Characteristics:**
- Warm limestone ground (`#f6f5f0`) with pure white operational planes (`#ffffff`) and `1px` warm-stone hairline rules (`#e2dfd7`).
- Single unified `60px` light top navigation bar (`52px` top + `60px` bottom bar on mobile) with a restrained `2px` Deep Apothecary Pine active indicator.
- Unified bilingual typography (`Readex Pro`) with a strict `12px` minimum floor and tabular `JetBrains Mono` LTR-isolated stamps (`LOT`, `EXP`, barcodes, receipt numbers, keycaps).
- Consistent shared component anatomy across `Button`, `TextField`, `NumericInput`, `SearchInput`, `SelectField`, `DateField`, `TextareaField`, `Switch`, `Checkbox`, `Badge`, `Modal`, `SectionHeader`, `SegmentedTabs`, and `EmptyState`.

## Colors

A restrained, high-contrast daylight palette engineered for calm focus and effortless counter scanning.

### Primary
- **Deep Apothecary Pine** (`#115e59`): Primary CTAs (`تحصيل نقدي`, `حفظ الصنف`, `اعتماد الفاتورة`), active navigation underline, active dispensing unit (`علبة / شريط / قرص`), active switches/checkboxes, and keyboard focus rings (`7.7:1` contrast with white).
- **Pine Hover / Active** (`#0f4f4a` / `#0c3f3b`): Press and hover depth for primary controls.
- **Pine Soft Wash** (`#eef6f5`) & **Pine Border** (`#b7d5d2`): Subtle selection tint for active cart items, selected accounts, and primary badges.

### Secondary & Accent
- **Slate Charcoal** (`#2c3a40`): Secondary neutral emphasis when needed (never used as panel/modal header wallpaper).
- **Warm Ochre** (`#b45309`): Restrained caution accent paired with soft warning surfaces for dual-price conflicts and low-stock notices.

### Neutral
- **Limestone Ground** (`#f6f5f0`): Calm outer canvas separating white operational planes without heavy drop shadows.
- **Pure White Surface** (`#ffffff`): Panels, tables, forms, dialogs, and resting inputs.
- **Subtle Well** (`#efede7`): Recessed table sub-headers, invoice checkout footers, inactive segmented tracks, and mono stamp chips.
- **Hairline Rule** (`#e2dfd7`): Structural `1px` dividers between rows and sections.
- **Control Border** (`#c9c5ba`): Resting border for interactive inputs, selects, and secondary buttons.
- **Primary Ink** (`#182024`), **Secondary Ink** (`#4c585e`), **Muted Ink** (`#6b757a`): Clear 3-tier readable text hierarchy (all meeting AA contrast on white).

### Semantic State Colors
- **Success** (`#166534`, soft `#f0fdf4`, border `#bbf7d0`): Net profit, synced state, active status, lowest supplier offer, bonus confirmation.
- **Warning** (`#9a4a0a`, soft `#fffbeb`, border `#fde68a`): Near-expiry batches, low stock, dual-price shelf warnings, offline notice, pending balance.
- **Danger** (`#b91c1c`, soft `#fef2f2`, border `#fecaca`): Expired auto-blocked stock, form validation errors, destructive void/delete actions.
- **Info** (`#1e4e79`, soft `#f0f7fc`, border `#bfd9ed`): Neutral informational notices and Admin role badge.

### Named Rules
**The One Primary Rule.** Deep Apothecary Pine (`#115e59`) is reserved strictly for the single primary action per context, active navigation/tab indicator, active unit pill, and focus state — never sprayed as decorative header bars or card backgrounds.
**The Ruled Plane Rule.** Related operational items (medicines, batches, suppliers, invoices, team members) sit as hairline-divided (`divide-y`) rows inside ONE flat bordered white surface — never nested cards inside cards.

## Typography

**Product Sans (Arabic & Latin):** `Readex Pro` (`400`–`700`, system sans fallback) for unified dual-script balance, natural Arabic legibility, and calm visual weight without screaming bold headers.
**Code & Stamp Mono:** `JetBrains Mono` (`400`–`600`, monospace fallback) with `font-variant-numeric: tabular-nums` and `direction: ltr; unicode-bidi: isolate` for `LOT`, `EXP`, barcodes, receipt numbers, ISO dates, and keyboard shortcuts.

### Hierarchy
- **Display Total** (`700`, `28px` / `1.75rem`, line-height `1.1`, tabular): Active POS invoice total due only.
- **Page Title** (`600`, `20px` / `1.25rem`, line-height `1.3`): Top workspace headings (`المخزون والجرد`, `المشتريات والموردون`).
- **Section Title** (`600`, `16px` / `1rem`, line-height `1.35`): Modal titles and plain section headers.
- **Item Title** (`600`, `15px` / `0.9375rem`, line-height `1.4`): Medicine trade names, supplier names, and invoice titles.
- **Body / Controls** (`400`–`500`, `14px` / `0.875rem`, line-height `1.55`): Inputs, selects, button labels, prose, and data rows.
- **Label** (`500`, `13px` / `0.8125rem`, line-height `1.35`): Persistent form field labels above controls.
- **Caption / Stamp** (`400`–`500`, `12px` / `0.75rem`, line-height `1.35`): Strict minimum floor across metadata, helper text, error messages, badges, and mono stamps.

## Layout

- **Global Shell:** Single unified `60px` light top bar (`bg-surface border-b border-border`) on `md+` with inline navigation tabs (`POS`, `Inventory`, `Purchases`, `Summary`, `Admin`). Mobile (`<md`) uses a compact `52px` top bar and fixed `60px` bottom navigation bar (`safe-bottom`).
- **Containers:** `max-w-7xl` on `POS` and top bar, `max-w-6xl` on `Inventory`/`Purchases`/`Dashboard`, `max-w-5xl` on `Settings`/`Onboarding`.
- **POS Split:** `lg:grid-cols-12` (`7` cols search + pinned inline strip + ruled quick-pick surface, `5` cols sticky Active Sale Invoice at `lg:top-[76px]`).
- **Spacing Scale:** `4px`, `8px`, `12px`, `16px`, `24px`, `32px` with generous separation between workflow sections (`space-y-5` / `space-y-6`) and more space above headings than below.

## Elevation & Depth

Surfaces are predominantly flat, structured by `1px solid #e2dfd7` hairlines rather than drop shadows.

- **Subtle (`ps-card`):** `0 1px 2px rgba(24, 32, 36, 0.04)` — light grounding on standalone entry/summary panels.
- **Elevated (`ps-elevated`):** `0 8px 24px -6px rgba(24, 32, 36, 0.10), 0 2px 6px -2px rgba(24, 32, 36, 0.05)` — sticky POS invoice, search suggestion popovers, floating mobile checkout bar, and overflow menus.
- **Modal (`ps-modal`):** `0 20px 44px -12px rgba(24, 32, 36, 0.22), 0 4px 12px -2px rgba(24, 32, 36, 0.08)` — centered desktop dialogs / mobile bottom sheets over a `50%` charcoal scrim (`bg-[#182024]/50`).

## Shapes

- **Panels & Modals:** `10px` radius (`rounded-[10px]`) for calm architectural precision.
- **Controls (Buttons, Inputs, Selects, Dates, Segmented Tracks):** `8px` radius (`rounded-lg`).
- **Badges & Mono Stamps:** `4px` radius (`rounded`).
- **Borders:** `1px solid #e2dfd7` structural rules, `1px solid #c9c5ba` interactive borders, `1px dashed #c9c5ba` invoice tear-line.

## Components

All reusable UI controls live under `apps/web/src/presentation/components/ui/`:
- **`Button`:** Variants `primary`, `secondary`, `ghost`, `destructive`, `destructive-outline`; sizes `sm` (`36px`), `md` (`44px`), `lg` (`48px`); loading spinner state.
- **`TextField`:** Persistent visible label with required `*`, `44px` height, `8px` radius, hover/focus/disabled/read-only/invalid/loading states, helper text, and accessible icon-paired error message.
- **`NumericInput`:** Dedicated tabular numeric input with RTL/LTR-safe recessed unit/currency suffix (`ج.م`, `EGP`, `%`, `علبة`).
- **`SearchInput`:** Dedicated `44px`–`46px` search bar with leading search icon, loading spinner, clear button, and optional `F2` keycap.
- **`SelectField` & `DateField` & `TextareaField`:** Standardized heights, logical chevron placement, LTR-isolated dates, and accessible error association.
- **`Switch` & `Checkbox`:** Accessible immediate on/off switches (strip/tablet sales, return invoice) and multi-select checkboxes (preload catalog, invite link).
- **`Badge`:** Restrained `12px` semantic indicators only (`neutral`, `primary`, `success`, `warning`, `danger`, `info`).
- **`Modal`:** Clean white light-header portal dialog (mobile bottom sheet -> desktop centered), Escape & backdrop dismissal, optional sticky footer.
- **`SectionHeader`, `SegmentedTabs`, `EmptyState`:** Plain section titles without icon tiles, underline & segmented tab controls, and actionable empty states.

## Do's and Don'ts

### Do:
- **Do** use logical CSS utilities (`start`, `end`, `ps`, `pe`, `ms`, `me`, `text-start`, `text-end`, `border-s`) for complete Arabic RTL / English LTR parity.
- **Do** isolate mixed-direction tokens (`LOT`, `EXP`, barcodes, receipt codes, ISO dates, `%`) with LTR isolation and `tabular-nums`.
- **Do** enforce a `12px` (`text-xs`) minimum font size and persistent visible labels above every form control.
- **Do** group related form fields by workflow and use progressive disclosure for optional sections (such as initial opening stock).
- **Do** keep `44px` minimum height on primary interactive controls and `36px` on compact inline row actions.

### Don't:
- **Don't** place dark navy headers or colored accent stripes (`h-1 bg-*`, `border-l-4`) on cards, panels, or modals.
- **Don't** nest rounded bordered cards inside other rounded bordered cards or build grids of identical icon-tile KPI cards.
- **Don't** use `font-black` / `font-extrabold` everywhere — reserve `700` for totals and `600` for headings/titles.
- **Don't** communicate form errors or status through color alone; always pair with concise text and/or an icon.
- **Don't** distort, crop unpredictably, or replace official PharmaSwitch assets under `apps/web/public/brand/`.
