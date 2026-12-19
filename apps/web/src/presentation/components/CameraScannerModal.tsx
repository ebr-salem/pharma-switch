import React, { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/library';
import { Barcode, Camera, Sparkles, X } from 'lucide-react';
import { playScanBeep } from '../../infrastructure/scanner/audioFeedback';
import { useApp } from '../context/AppContext';
import { t } from '../i18n/teamTranslations';

interface CameraScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDetected: (barcode: string) => void;
  title?: string;
}

const QUICK_TEST_BARCODES = [
  { label: 'بنادول إكسترا (تسعيرتان)', code: '6221044001125' },
  { label: 'أوجمنتين 1 جم', code: '6221044223107' },
  { label: 'كتافلام 50 مجم', code: '6221018011402' },
  { label: 'كونكور 5 مجم (3 شرائط)', code: '6223001450228' },
  { label: 'زيثروماكس (منتهي الصلاحية!)', code: '6221055003118' },
];

export const CameraScannerModal: React.FC<CameraScannerModalProps> = ({
  isOpen,
  onClose,
  onDetected,
  title,
}) => {
  const { locale } = useApp();
  const modalTitle = title ?? t(locale, 'مسح باركود الدواء بالكاميرا', 'Scan Medicine Barcode');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setCameraError(null);
    let cancelled = false;
    let stream: MediaStream | null = null;
    let zxingReader: BrowserMultiFormatReader | null = null;
    let rafId: number | null = null;

    const handleCode = (code: string) => {
      if (cancelled || !code) return;
      cancelled = true;
      playScanBeep();
      onDetected(code);
      onClose();
    };

    async function startCamera() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setCameraError(
            'الكاميرا تتطلب اتصالاً آمناً (HTTPS) أو متصفحاً حديثاً. يمكنك كتابة الرقم أو تجربة الأزرار السريعة بالأسفل فوراً.'
          );
          return;
        }

        const NativeDetector = (window as unknown as { BarcodeDetector?: any }).BarcodeDetector;

        if (NativeDetector) {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' } },
            audio: false,
          });
          if (cancelled) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            await videoRef.current.play();
          }
          const detector = new NativeDetector({
            formats: ['ean_13', 'ean_8', 'code_128', 'code_39', 'qr_code', 'data_matrix'],
          });

          const tick = async () => {
            if (cancelled) return;
            try {
              if (videoRef.current && videoRef.current.readyState >= 2) {
                const codes = await detector.detect(videoRef.current);
                if (codes && codes.length > 0 && codes[0].rawValue) {
                  handleCode(String(codes[0].rawValue));
                  return;
                }
              }
            } catch {
              // ignore frame errors
            }
            rafId = requestAnimationFrame(tick);
          };
          rafId = requestAnimationFrame(tick);
        } else {
          zxingReader = new BrowserMultiFormatReader();
          await zxingReader.decodeFromConstraints(
            { video: { facingMode: { ideal: 'environment' } } },
            videoRef.current!,
            (result) => {
              if (result) {
                handleCode(result.getText());
              }
            }
          );
        }
      } catch {
        if (!cancelled) {
          setCameraError(
            'لم يتم منح إذن الكاميرا أو الجهاز بدون كاميرا. يمكنك إدخال الرقم يدوياً أو استخدام المحاكاة السريعة بالأسفل.'
          );
        }
      }
    }

    void startCamera();

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (zxingReader) zxingReader.reset();
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [isOpen, onClose, onDetected]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="camera-scanner-title"
      className="ps-modal-backdrop fixed inset-0 z-50 bg-ps-dark/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="ps-modal-panel bg-white w-full sm:max-w-md rounded-t-xl sm:rounded-xl overflow-hidden shadow-ps-modal border border-ps-border max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 bg-ps-dark text-white shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Camera className="w-4 h-4 text-brand-400 shrink-0" />
            <h3 id="camera-scanner-title" className="font-extrabold text-sm truncate">
              {modalTitle}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center shrink-0 transition-colors"
            aria-label={t(locale, 'إغلاق', 'Close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="h-1 bg-brand-600 w-full shrink-0" aria-hidden="true" />

        <div className="p-4 space-y-4 overflow-y-auto safe-sheet-bottom sm:pb-4">
          {/* Camera Viewfinder with Crisp SVG Reticle */}
          <div className="relative bg-ps-dark rounded-lg overflow-hidden aspect-video flex items-center justify-center border border-slate-800">
            <video
              ref={videoRef}
              className="w-full h-full object-cover"
              playsInline
              muted
            />
            <div className="absolute inset-5 pointer-events-none flex items-center justify-center">
              <svg
                viewBox="0 0 240 120"
                className="w-full h-full max-w-[240px] max-h-[120px]"
                fill="none"
                aria-hidden="true"
              >
                <path d="M2 24V2H24" stroke="#2dd4bf" strokeWidth="3" />
                <path d="M216 2H238V24" stroke="#2dd4bf" strokeWidth="3" />
                <path d="M2 96V118H24" stroke="#2dd4bf" strokeWidth="3" />
                <path d="M216 118H238V96" stroke="#2dd4bf" strokeWidth="3" />
                <line x1="16" y1="60" x2="224" y2="60" stroke="#2dd4bf" strokeWidth="1.5" strokeOpacity="0.85" />
              </svg>
            </div>
            {cameraError && (
              <div className="absolute inset-0 bg-ps-dark/95 p-4 flex flex-col items-center justify-center text-center gap-2">
                <Barcode className="w-6 h-6 text-brand-400" />
                <p className="text-xs text-slate-200 font-semibold leading-relaxed max-w-xs">
                  {cameraError}
                </p>
              </div>
            )}
          </div>

          {/* Manual Barcode Input Fallback */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (manualCode.trim()) {
                playScanBeep();
                onDetected(manualCode.trim());
                setManualCode('');
                onClose();
              }
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              inputMode="numeric"
              dir="ltr"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="622xxxxxxxxxx"
              className="ps-input flex-1 ps-code text-start"
            />
            <button type="submit" className="ps-btn-primary shrink-0 px-4">
              {t(locale, 'إدخال', 'Submit')}
            </button>
          </form>

          {/* Quick Demo Barcode Simulator */}
          <div className="ps-well p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-ps-navy">
              <Sparkles className="w-3.5 h-3.5 text-brand-600 shrink-0" />
              <span>
                {t(
                  locale,
                  'محاكاة مسح سريع (للتجربة بدون علبة دواء):',
                  'Quick scan simulator (test without physical box):'
                )}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_TEST_BARCODES.map((item) => (
                <button
                  key={item.code}
                  type="button"
                  onClick={() => {
                    playScanBeep();
                    onDetected(item.code);
                    onClose();
                  }}
                  className="px-2.5 py-1.5 min-h-[34px] rounded-md bg-white hover:bg-brand-600 hover:text-white hover:border-brand-600 text-ps-navy border border-ps-strong text-xs font-bold transition-colors"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
