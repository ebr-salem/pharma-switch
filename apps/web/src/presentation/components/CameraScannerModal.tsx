import React, { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/library';
import { Camera, Sparkles, X } from 'lucide-react';
import { playScanBeep } from '../../infrastructure/scanner/audioFeedback';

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
  title = 'مسح باركود الدواء بالكاميرا',
}) => {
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
          setCameraError('الكاميرا تتطلب اتصالاً آمناً (HTTPS) أو متصفحاً حديثاً. يمكنك تجربة الأزرار السريعة بالأسفل فوراً.');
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
          setCameraError('لم يتم منح إذن الكاميرا أو الجهاز بدون كاميرا. يمكنك استخدام المحاكاة السريعة بالأسفل للتجربة.');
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
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2 font-bold text-slate-800">
            <Camera className="w-5 h-5 text-teal-600" />
            <span>{title}</span>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <div className="relative bg-slate-900 rounded-2xl overflow-hidden aspect-video flex items-center justify-center">
            <video
              ref={videoRef}
              className="w-full h-full object-cover"
              playsInline
              muted
            />
            {/* Target Scanning Guide Frame */}
            <div className="absolute inset-6 border-2 border-teal-400/80 rounded-xl pointer-events-none flex items-center justify-center">
              <div className="w-full h-0.5 bg-red-500/80 animate-pulse" />
            </div>
            {cameraError && (
              <div className="absolute inset-0 bg-slate-900/95 p-4 flex items-center justify-center text-center text-xs text-slate-200 leading-relaxed">
                {cameraError}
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
                onClose();
              }
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              inputMode="numeric"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="أو اكتب رقم الباركود يدوياً..."
              className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            <button
              type="submit"
              className="px-4 py-2.5 rounded-xl bg-teal-700 text-white text-sm font-bold hover:bg-teal-800"
            >
              إدخال
            </button>
          </form>

          {/* Quick Demo Barcode Simulator for Prospective Clients Testing Without Physical Boxes */}
          <div className="bg-teal-50/70 border border-teal-100 rounded-2xl p-3">
            <div className="flex items-center gap-1.5 text-xs font-bold text-teal-800 mb-2">
              <Sparkles className="w-3.5 h-3.5" />
              <span>محاكاة مسح باركود سريع (للتجربة بدون علبة دواء):</span>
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
                  className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-teal-600 hover:text-white text-slate-700 border border-teal-200 text-xs font-semibold transition-colors"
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
