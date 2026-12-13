# صيديلياتي — نظام إدارة الصيدلية المستقلة في مصر (Mobile-First & Offline-First PWA)

مشروع **MVP متكامل** مبني بهندسة **Modular Clean Architecture** لخدمة صاحب الصيدلية المستقلة في مصر، مصمم ليعمل من **الموبايل أولاً (بيد واحدة)** ومن الكمبيوتر وقارئ الباركود الخارجي، مع عمل كامل **بدون إنترنت (Offline-First PWA)** ومزامنة سحابية آمنة تمنع تكرار الفواتير.

---

## المعمارية الهندسية (Modular Clean Architecture)

المشروع مقسّم كـ Monorepo (`npm workspaces`) إلى 3 أجزاء معزولة الطبقات:

1. **`packages/shared-domain/` (Pure Domain Core - صفر اعتماديات خارجية)**
   - **`entities/`**: الكيانات الأساسية (`Product`, `Batch`, `SaleInvoice`, `PurchaseInvoice`, `Supplier`, `StockAdjustment`, `AppUser`, `AuditLogEntry`, `SyncOperation`).
   - **`value-objects/UnitConversion.ts`**: تخزين المخزون بأصغر وحدة صحيحة (`Integer Base Units`) لحل مشكلة تجزئة `علبة ← شريط ← قرص` (مثل `1/3` علبة كونكور 3 شرائط) بدقة `100%` بدون أخطاء الكسور العشرية.
   - **`services/FefoAllocator.ts`**: الصرف التلقائي للأقرب انتهاءً (`FEFO`)، الحظر التلقائي للمنتهي الصلاحية على شاشة البيع، واكتشاف **أزمة التسعيرتين** على الرف.
   - **`services/PurchaseCostCalculator.ts`**: حساب **صافي تكلفة العلبة الحقيقي** بعد خصم الصيدلي والخصم الإضافي و**البونص المجاني** لحساب صافي الربح الفعلي (`COGS`).
   - **`services/AlertEvaluator.ts`**: الإجابة الفورية عن الأسئلة الأربعة اليومية لمالك الصيدلية.
   - **`permissions/RolePermissions.ts`**: صلاحيات دقيقة (`OWNER`, `PHARMACIST`, `ASSISTANT`).

2. **`apps/api/` (Backend Clean Architecture — Fastify + PostgreSQL)**
   - **`domain/repositories/`**: واجهات المستودعات (`IPharmacyRepository`).
   - **`application/use-cases/`**: حالات الاستخدام للتسجيل، الوضع التجريبي الفوري (`Demo Mode`)، والمزامنة المقاومة للتكرار (`Idempotent UUID Sync`).
   - **`infrastructure/`**: مستودع `PostgreSQL` مع معاملات `ACID` وجدول `processed_sync_ops` لمنع تكرار أي فاتورة عند تذبذب الإنترنت.
   - **`presentation/`**: نقاط الاتصال REST API المحمية بـ JWT.

3. **`apps/web/` (Offline-First & Mobile-First PWA — React + Vite + Workbox + Dexie IndexedDB + Tailwind RTL)**
   - **`infrastructure/db/DexieDatabase.ts`**: قاعدة بيانات محلية كاملة على جهاز الصيدلي (`IndexedDB`).
   - **`application/OfflinePharmacyService.ts`**: تنفيذ البيع والمرتجعات والمشتريات والجرد محلياً في أقل من `10ms` حتى مع انقطاع الإنترنت تماماً، مع جدولة العمليات في `Sync Queue` وتشغيل المزامنة بـ 3 آليات (عودة الإنترنت، فتح التطبيق، وزر مزامنة يدوي).
   - **`presentation/pages/`**: واجهات عربية RTL سريعة بيد واحدة (`POS`, `Purchases`, `Inventory & Stocktake`, `Owner Summary`, `Settings & Audit Log`).

---

## التشغيل السريع باستخدام Docker

```bash
docker compose up -d --build
```

يعمل التطبيق بالكامل (الواجهة + الـ API + قاعدة بيانات PostgreSQL) على المنفذ:
- `http://localhost:3002` (أو المنفذ المحدد في `.env` عبر `APP_PORT`).

> **ملاحظة لإرساله للعملاء (HTTPS):** لتفعيل تثبيت الـ PWA وفتح كاميرا الباركود مباشرة على موبايلات العملاء، اربط دومين فرعي عبر Nginx / Certbot أو Cloudflare Tunnel إلى `http://127.0.0.1:3002`.

---

## كيف تضيف مميزات المرحلة الثانية والثالثة بسهولة؟

بفضل فصل الطبقات، يمكنك إضافة أي ميزة جديدة كموديول مستقل:
1. أضف القواعد الحسابية النقية في `packages/shared-domain/src/services/` (مثلاً `ShiftTreasuryCalculator` للورديات والخزنة أو `CreditLimitChecker` للبيع الآجل/الشكك).
2. أضف نوع العملية الجديد في `SyncOperationType` ليُحفظ أوفلاين في `DexieDatabase` ويُزامن في `PostgresPharmacyRepository`.
3. أضف شاشة أو Drawer خفيف في `apps/web/src/presentation/pages/`.
