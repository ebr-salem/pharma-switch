import React, { useState } from 'react';
import { CheckCircle2, Smartphone, Sparkles, WifiOff, Zap } from 'lucide-react';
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
    <div className="min-h-screen bg-gradient-to-b from-teal-900 via-teal-800 to-slate-900 text-white flex flex-col justify-center px-4 py-8">
      <div className="max-w-lg w-full mx-auto space-y-6">
        {/* Brand Header */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-3xl bg-white text-teal-800 font-black text-3xl shadow-xl">
            ص
          </div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
            صيديلياتي | إدارة الصيدلية ببساطة
          </h1>
          <p className="text-teal-100 text-sm sm:text-base leading-relaxed">
            صُمم خصيصاً للصيدلية المستقلة في مصر — بيع وفواتير في ثوانٍ من موبايلك أو الكمبيوتر، حتى مع انقطاع الإنترنت.
          </p>
        </div>

        {/* Value Pills */}
        <div className="grid grid-cols-3 gap-2 text-center text-xs font-bold">
          <div className="bg-white/10 backdrop-blur rounded-2xl p-2.5 flex flex-col items-center gap-1">
            <Zap className="w-4 h-4 text-teal-300" />
            <span>بيع في 3 نقرات</span>
          </div>
          <div className="bg-white/10 backdrop-blur rounded-2xl p-2.5 flex flex-col items-center gap-1">
            <WifiOff className="w-4 h-4 text-amber-300" />
            <span>يعمل بدون إنترنت</span>
          </div>
          <div className="bg-white/10 backdrop-blur rounded-2xl p-2.5 flex flex-col items-center gap-1">
            <Smartphone className="w-4 h-4 text-emerald-300" />
            <span>باركود بالكاميرا</span>
          </div>
        </div>

        {/* Main Card */}
        <div className="bg-white text-slate-900 rounded-3xl p-5 sm:p-6 shadow-2xl space-y-5">
          {/* Mode Switcher */}
          <div className="grid grid-cols-3 bg-slate-100 p-1 rounded-2xl text-xs sm:text-sm font-bold">
            <button
              type="button"
              onClick={() => setMode('demo')}
              className={`py-2.5 rounded-xl transition-all ${
                mode === 'demo' ? 'bg-teal-700 text-white shadow' : 'text-slate-600'
              }`}
            >
              تجربة فورية
            </button>
            <button
              type="button"
              onClick={() => setMode('register')}
              className={`py-2.5 rounded-xl transition-all ${
                mode === 'register' ? 'bg-teal-700 text-white shadow' : 'text-slate-600'
              }`}
            >
              صيدلية جديدة
            </button>
            <button
              type="button"
              onClick={() => setMode('login')}
              className={`py-2.5 rounded-xl transition-all ${
                mode === 'login' ? 'bg-teal-700 text-white shadow' : 'text-slate-600'
              }`}
            >
              تسجيل دخول
            </button>
          </div>

          {mode === 'demo' && (
            <div className="space-y-4">
              <div className="bg-teal-50 border border-teal-100 rounded-2xl p-4 space-y-2.5">
                <div className="flex items-center gap-2 font-extrabold text-teal-900 text-sm">
                  <Sparkles className="w-4 h-4 text-teal-600" />
                  <span>ماذا ستجرب الآن في الصيدلية التجريبية؟</span>
                </div>
                <ul className="space-y-1.5 text-xs text-slate-700 font-medium">
                  <li className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />
                    <span>تجزئة فورية (علبة / شريط / قرص) بدقة كاملة بدون كسور عشوائية.</span>
                  </li>
                  <li className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />
                    <span>تنبيه تلقائي لـ «أزمة التسعيرتين» (جرّب بيع بنادول إكسترا 76 ج و92 ج).</span>
                  </li>
                  <li className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />
                    <span>منع تلقائي لبيع الأدوية منتهية الصلاحية وصرف الأقرب انتهاءً (FEFO).</span>
                  </li>
                  <li className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />
                    <span>إدخال فاتورة مشتريات بالبونص وحساب صافي التكلفة والربح الحقيقي.</span>
                  </li>
                </ul>
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={handleStartDemo}
                className="w-full py-4 rounded-2xl bg-teal-700 hover:bg-teal-800 active:scale-[0.99] text-white font-black text-base shadow-lg shadow-teal-700/30 transition-all disabled:opacity-60"
              >
                {loading ? 'جاري تجهيز الصيدلية التجريبية...' : '🚀 افتح الصيدلية التجريبية الآن'}
              </button>
            </div>
          )}

          {mode === 'register' && (
            <form onSubmit={handleRegister} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">اسم الصيدلية</label>
                <input
                  type="text"
                  required
                  value={pharmacyName}
                  onChange={(e) => setPharmacyName(e.target.value)}
                  placeholder="مثال: صيدلية د. محمد طارق"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">اسم الصيدلي المالك</label>
                  <input
                    type="text"
                    required
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="د. محمد طارق"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">رقم الموبايل</label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="010xxxxxxxx"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">العنوان / المنطقة</label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="المدينة / القرية"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">كلمة المرور</label>
                  <input
                    type="password"
                    required
                    minLength={4}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="4 أحرف أو أرقام على الأقل"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={preloadCatalog}
                  onChange={(e) => setPreloadCatalog(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-teal-700"
                />
                <span className="text-xs font-semibold text-slate-700 leading-relaxed">
                  تجهيز الحساب بقائمة أشهر الأدوية المصرية (بالباركود، المادة الفعالة، وعدد الشرائط والأقراص جاهزة بدون أرصدة) لتبدأ فوراً.
                </span>
              </label>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 rounded-2xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-sm shadow-lg disabled:opacity-60"
              >
                {loading ? 'جاري إنشاء الصيدلية...' : 'إنشاء حساب الصيدلية مجاناً'}
              </button>
            </form>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">رقم الموبايل المسجل</label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="010xxxxxxxx"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">كلمة المرور</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 rounded-2xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-sm shadow-lg disabled:opacity-60"
              >
                {loading ? 'جاري الدخول...' : 'دخول إلى صيدليتي'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
