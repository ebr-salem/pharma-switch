import { useEffect, useRef } from 'react';

/**
 * Detects external USB or Bluetooth HID Barcode Scanners automatically.
 * Hardware scanners emit rapid keystrokes (< 45ms apart) followed by Enter.
 */
export function useHardwareBarcodeScanner(onBarcodeScanned: (barcode: string) => void, enabled = true) {
  const bufferRef = useRef('');
  const lastKeyTimeRef = useRef(0);
  const callbackRef = useRef(onBarcodeScanned);
  callbackRef.current = onBarcodeScanned;

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      // Even if focused in an input without data-allow-scanner-capture, don't hijack normal typing
      if (isInput && !target.dataset.scannerReady) {
        return;
      }

      const now = Date.now();
      if (now - lastKeyTimeRef.current > 70) {
        bufferRef.current = '';
      }

      if (e.key === 'Enter') {
        if (e.defaultPrevented) {
          bufferRef.current = '';
          return;
        }
        if (bufferRef.current.length >= 5) {
          e.preventDefault();
          const code = bufferRef.current.trim();
          bufferRef.current = '';
          callbackRef.current(code);
        }
        return;
      }

      if (e.key.length === 1 && /[0-9A-Za-z\-]/.test(e.key)) {
        bufferRef.current += e.key;
        lastKeyTimeRef.current = now;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled]);
}
