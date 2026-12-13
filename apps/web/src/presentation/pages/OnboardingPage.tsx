import React, { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  WifiOff,
  Zap,
} from 'lucide-react';
import { ApiClient } from '../../infrastructure/api/ApiClient';
import { OfflinePharmacyService } from '../../application/OfflinePharmacyService';
import { useApp } from '../context/AppContext';

export const OnboardingPage: React.FC = () => {
  const { showToast } = useApp();
  const [mode, setMode] = useState<'demo' | 'register' | 'login'>('demo');
  const [loading, setLoading] = useState(false);

  // Register state
  const [pharmacyName, setPharmacyName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [password, setPassword] = useState('');
  const [preloadCatalog, setPreloadCatalog] = useState(true);

  const handleStartDemo = async () => {
    setLoading(true);
    try {
      await OfflinePharmacyService.launchInstantDemo();
      showToast('مرحباً بك في النسخة التجريبية! جرّب البيع بالباركود أو قطع الإنترنت.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تشغيل الوضع التجريبي', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const { token, snapshot } = await ApiClient.registerPharmacy({
        pharmacyName,
        ownerName,
        phone,
        address,
        password,
        preloadEgyptianCatalog: preloadCatalog,
      });
      ApiClient.setToken(token);
      await OfflinePharmacyService.hydrateSnapshotToLocal(snapshot);
      showToast(`تم إنشاء حساب "${snapshot.pharmacy.name}" بنجاح!`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر إنشاء الحساب', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const { token, snapshot } = await ApiClient.loginPharmacy({ phone, password });
      ApiClient.setToken(token);
      await OfflinePharmacyService.hydrateSnapshotToLocal(snapshot);
      showToast(`مرحباً بعودتك إلى ${snapshot.pharmacy.name}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'بيانات الدخول غير صحيحة', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-ps-ground text-ps-navy flex flex-col justify-center px-3.5 sm:px-6 py-6 sm:py-10">
      <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 items-stretch">
        {/* Right Panel (RTL Start): Official PharmaSwitch Identity & Core Pharmacy Value */}
        <div className="lg:col-span-5 bg-ps-dark text-white rounded-2xl p-5 sm:p-7 flex flex-col justify-between gap-6 border border-slate-800 shadow-ps-elevated">
          <div className="space-y-4">
            {/* Official Horizontal Brand Wordmark on Dark Navy (#0b1120) */}
            <div className="flex items-center justify-between">
              <img
                src="/brand/logo-wordmark-dark.png"
                alt="PharmaSwitch"
                className="h-10 sm:h-12 w-auto object-contain"
              />
            </div>

            <div className="space-y-2 pt-1">
              <h1 className="text-xl sm:text-2xl font-extrabold leading-snug text-white">
                إدارة الصيدلية اليومية ببساطة ودقة
              </h1>
              <p className="text-slate-300 text-xs sm:text-sm leading-relaxed font-medium">
                صُمم خصيصاً للصيدلية المستقلة في مصر — بيع وفواتير ومخزون في ثوانٍ من موبايلك أو الكمبيوتر، حتى مع انقطاع الإنترنت.
              </p>
            </div>
          </div>

          {/* 3 Practical Value Pillars */}
          <div className="grid grid-cols-3 lg:grid-cols-1 gap-2 sm:gap-2.5">
            <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-2.5 sm:p-3 flex flex-col lg:flex-row items-center lg:items-center gap-1.5 lg:gap-3 text-center lg:text-right">
              <div className="w-8 h-8 rounded-lg bg-brand-600/20 text-brand-400 flex items-center justify-center shrink-0">
                <Zap className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-extrabold text-white">بيع في 3 نقرات</div>
                <div className="hidden lg:block text-[11px] text-slate-400">
                  تجزئة علبة وشريط وقرص بحساب دقيق
                </div>
              </div>
            </div>

            <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-2.5 sm:p-3 flex flex-col lg:flex-row items-center lg:items-center gap-1.5 lg:gap-3 text-center lg:text-right">
              <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-300 flex items-center justify-center shrink-0">
                <WifiOff className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-extrabold text-white">يعمل بدون إنترنت</div>
                <div className="hidden lg:block text-[11px] text-slate-400">
                  حفظ فوري على جهازك ومزامنة تلقائية
                </div>
              </div>
            </div>

            <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-2.5 sm:p-3 flex flex-col lg:flex-row items-center lg:items-center gap-1.5 lg:gap-3 text-center lg:text-right">
              <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-300 flex items-center justify-center shrink-0">
                <Smartphone className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-extrabold text-white">باركود بالكاميرا</div>
                <div className="hidden lg:block text-[11px] text-slate-400">
                  يدعم كاميرا الموبايل وقارئ الباركود
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Left Panel (RTL End): Interactive Mode Switcher & Forms */}
        <div className="lg:col-span-7 ps-card p-4 sm:p-7 flex flex-col justify-between space-y-5">
          <div className="space-y-5">
            {/* Mode Segmented Control */}
            <div
              role="tablist"
              aria-label="طريقة البدء"
              className="grid grid-cols-3 bg-slate-100 border border-ps-border p-1 rounded-xl text-xs sm:text-sm font-extrabold"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'demo'}
                onClick={() => setMode('demo')}
                className={`min-h-[40px] py-2 px-1.5 rounded-lg transition-colors ${
                  mode === 'demo'
                    ? 'bg-white text-ps-navy shadow-sm border border-slate-200/80'
                    : 'text-slate-600 hover:text-ps-navy'
                }`}
              >
                تجربة فورية
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                onClick={() => setMode('register')}
                className={`min-h-[40px] py-2 px-1.5 rounded-lg transition-colors ${
                  mode === 'register'
                    ? 'bg-white text-ps-navy shadow-sm border border-slate-200/80'
                    : 'text-slate-600 hover:text-ps-navy'
                }`}
              >
                صيدلية جديدة
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => setMode('login')}
                className={`min-h-[40px] py-2 px-1.5 rounded-lg transition-colors ${
                  mode === 'login'
                    ? 'bg-white text-ps-navy shadow-sm border border-slate-200/80'
                    : 'text-slate-600 hover:text-ps-navy'
                }`}
              >
                تسجيل دخول
              </button>
            </div>

            {mode === 'demo' && (
              <div className="space-y-4">
                <div className="bg-brand-50/70 border border-brand-100 rounded-xl p-4 sm:p-5 space-y-3">
                  <div className="flex items-center gap-2 font-extrabold text-brand-950 text-sm">
                    <Sparkles className="w-4 h-4 text-brand-600 shrink-0" />
                    <span>ماذا ستجرب الآن في الصيدلية التجريبية؟</span>
                  </div>
                  <ul className="space-y-2.5 text-xs sm:text-sm text-slate-700 font-semibold leading-relaxed">
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-brand-600 shrink-0 mt-0.5" />
                      <span>تجزئة فورية (علبة / شريط / قرص) بدقة كاملة بدون كسور عشوائية.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-brand-600 shrink-0 mt-0.5" />
                      <span>تنبيه تلقائي لـ «أزمة التسعيرتين» (جرّب بيع بنادول إكسترا 76 ج و92 ج).</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-brand-600 shrink-0 mt-0.5" />
                      <span>منع تلقائي لبيع الأدوية منتهية الصلاحية وصرف الأقرب انتهاءً (FEFO).</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-brand-600 shrink-0 mt-0.5" />
                      <span>إدخال فاتورة مشتريات بالبونص وحساب صافي التكلفة والربح الحقيقي.</span>
                    </li>
                  </ul>
                </div>

                <button
                  type="button"
                  disabled={loading}
                  onClick={handleStartDemo}
                  className="ps-btn-primary w-full py-3.5 text-base font-extrabold"
                >
                  <span>
                    {loading ? 'جاري تجهيز الصيدلية التجريبية...' : 'افتح الصيدلية التجريبية الآن'}
                  </span>
                  {!loading && <ArrowLeft className="w-5 h-5" />}
                </button>
              </div>
            )}

            {mode === 'register' && (
              <form onSubmit={handleRegister} className="space-y-3.5">
                <div>
                  <label
                    htmlFor="reg-pharmacy-name"
                    className="block text-xs font-extrabold text-slate-700 mb-1"
                  >
                    اسم الصيدلية
                  </label>
                  <input
                    id="reg-pharmacy-name"
                    type="text"
                    required
                    value={pharmacyName}
                    onChange={(e) => setPharmacyName(e.target.value)}
                    placeholder="مثال: صيدلية د. محمد طارق"
                    className="ps-input"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="reg-owner-name"
                      className="block text-xs font-extrabold text-slate-700 mb-1"
                    >
                      اسم الصيدلي المالك
                    </label>
                    <input
                      id="reg-owner-name"
                      type="text"
                      required
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      placeholder="د. محمد طارق"
                      className="ps-input"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="reg-phone"
                      className="block text-xs font-extrabold text-slate-700 mb-1"
                    >
                      رقم الموبايل
                    </label>
                    <input
                      id="reg-phone"
                      type="tel"
                      inputMode="tel"
                      dir="ltr"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="010xxxxxxxx"
                      className="ps-input text-right ps-num"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="reg-address"
                      className="block text-xs font-extrabold text-slate-700 mb-1"
                    >
                      العنوان / المنطقة
                    </label>
                    <input
                      id="reg-address"
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="المدينة / القرية"
                      className="ps-input"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="reg-password"
                      className="block text-xs font-extrabold text-slate-700 mb-1"
                    >
                      كلمة المرور
                    </label>
                    <input
                      id="reg-password"
                      type="password"
                      required
                      minLength={4}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="4 أحرف أو أرقام على الأقل"
                      className="ps-input"
                    />
                  </div>
                </div>

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-ps-recessed border border-ps-border cursor-pointer hover:border-brand-300 transition-colors">
                  <input
                    type="checkbox"
                    checked={preloadCatalog}
                    onChange={(e) => setPreloadCatalog(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-brand-600 shrink-0"
                  />
                  <span className="text-xs font-semibold text-slate-700 leading-relaxed">
                    تجهيز الحساب بقائمة أشهر الأدوية المصرية (بالباركود، المادة الفعالة، وعدد الشرائط والأقراص جاهزة بدون أرصدة) لتبدأ فوراً.
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={loading}
                  className="ps-btn-primary w-full py-3.5 text-sm font-extrabold"
                >
                  {loading ? 'جاري إنشاء الصيدلية...' : 'إنشاء حساب الصيدلية مجاناً'}
                </button>
              </form>
            )}

            {mode === 'login' && (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label
                    htmlFor="login-phone"
                    className="block text-xs font-extrabold text-slate-700 mb-1"
                  >
                    رقم الموبايل المسجل
                  </label>
                  <input
                    id="login-phone"
                    type="tel"
                    inputMode="tel"
                    dir="ltr"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="010xxxxxxxx"
                    className="ps-input text-right ps-num"
                  />
                </div>
                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-extrabold text-slate-700 mb-1"
                  >
                    كلمة المرور
                  </label>
                  <input
                    id="login-password"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="ps-input"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="ps-btn-primary w-full py-3.5 text-sm font-extrabold"
                >
                  {loading ? 'جاري الدخول...' : 'دخول إلى صيدليتي'}
                </button>
              </form>
            )}
          </div>

          {/* Subtle Trust Footer */}
          <div className="pt-3 border-t border-ps-border flex items-center justify-center gap-1.5 text-[11px] text-slate-500 font-semibold">
            <ShieldCheck className="w-3.5 h-3.5 text-brand-600 shrink-0" />
            <span>حفظ محلي فوري على جهازك مع مزامنة سحابية مشفرة</span>
          </div>
        </div>
      </div>
    </div>
  );
};
