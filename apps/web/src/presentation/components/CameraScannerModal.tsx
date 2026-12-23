import React, { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/library';
import { Barcode } from 'lucide-react';
import { playScanBeep } from '../../infrastructure/scanner/audioFeedback';
import { useApp } from '../context/AppContext';
import { t } from '../i18n/teamTranslations';
import { Button, Modal, TextField } from './ui';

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
  { label: 'كونكور 5 مجم', code: '6223001450228' },
  { label: 'زيثروماكس (منتهي)', code: '6221055003118' },
];

export const CameraScannerModal: React.FC<CameraScannerModalProps> = ({
  isOpen,
  onClose,
  onDetected,
  title,
}) => {
  const { locale } = useApp();
  const modalTitle = title ?? t(locale, 'مسح باركود الدواء', 'Scan Medicine Barcode');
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
            t(
              locale,
              'الكاميرا تتطلب اتصالاً آمناً (HTTPS). يمكنك إدخال الرقم يدوياً بالأسفل.',
              'Camera requires HTTPS. You can enter the barcode manually below.'
            )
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
            stream.getTracks().forEach((tr) => tr.stop());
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
            t(
              locale,
              'تعذر تشغيل الكاميرا أو لم يُمنح الإذن. أدخل الرقم يدوياً أو استخدم الاختصار التجريبي بالأسفل.',
              'Camera unavailable or permission denied. Enter the code manually or pick a sample below.'
            )
          );
        }
      }
    }

    void startCamera();

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (zxingReader) zxingReader.reset();
      if (stream) stream.getTracks().forEach((tr) => tr.stop());
    };
  }, [isOpen, onClose, onDetected, locale]);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={modalTitle}
      closeLabel={t(locale, 'إغلاق', 'Close')}
      size="md"
      bodyClassName="p-4 sm:p-5 space-y-4"
    >
      {/* Viewfinder */}
      <div className="relative bg-ink-primary rounded-lg overflow-hidden aspect-video flex items-center justify-center border border-border">
        <video
          ref={videoRef}
          className="w-full h-full object-cover"
          playsInline
          muted
        />
        <div className="absolute inset-6 pointer-events-none flex items-center justify-center">
          <svg
            viewBox="0 0 240 120"
            className="w-full h-full max-w-[240px] max-h-[120px]"
            fill="none"
            aria-hidden="true"
          >
            <path d="M2 24V2H24" stroke="#ffffff" strokeWidth="2.5" strokeOpacity="0.9" />
            <path d="M216 2H238V24" stroke="#ffffff" strokeWidth="2.5" strokeOpacity="0.9" />
            <path d="M2 96V118H24" stroke="#ffffff" strokeWidth="2.5" strokeOpacity="0.9" />
            <path d="M216 118H238V96" stroke="#ffffff" strokeWidth="2.5" strokeOpacity="0.9" />
            <line x1="16" y1="60" x2="224" y2="60" stroke="#5a9992" strokeWidth="1.5" strokeOpacity="0.9" />
          </svg>
        </div>
        {cameraError && (
          <div className="absolute inset-0 bg-ink-primary/95 p-5 flex flex-col items-center justify-center text-center gap-2.5">
            <Barcode className="w-6 h-6 text-[#8ab9b3]" aria-hidden="true" />
            <p className="text-[13px] text-white/90 leading-relaxed max-w-xs">
              {cameraError}
            </p>
          </div>
        )}
      </div>

      {/* Manual Barcode Fallback */}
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
        className="flex items-end gap-2"
      >
        <TextField
          label={t(locale, 'إدخال رقم الباركود يدوياً', 'Enter barcode manually')}
          type="text"
          inputMode="numeric"
          dir="ltr"
          monospace
          value={manualCode}
          onChange={(e) => setManualCode(e.target.value)}
          placeholder="622xxxxxxxxxx"
          containerClassName="flex-1"
        />
        <Button type="submit" variant="primary" size="md">
          {t(locale, 'تطبيق', 'Apply')}
        </Button>
      </form>

      {/* Quick Test Barcodes */}
      <div className="pt-3 border-t border-border space-y-2">
        <div className="text-xs font-medium text-ink-muted">
          {t(
            locale,
            'تجربة سريعة بدون علبة دواء:',
            'Quick test without a physical box:'
          )}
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
              className="px-2.5 py-1.5 min-h-[34px] rounded-md bg-subtle hover:bg-primary-soft hover:text-primary hover:border-primary-border text-ink-primary border border-border text-xs font-medium transition-colors"
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
    </Modal>
  );
};
