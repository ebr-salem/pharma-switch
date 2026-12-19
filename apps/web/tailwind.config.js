/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Cairo"', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        brand: {
          50: '#f0fdfa',
          100: '#ccfbf1',
          200: '#99f6e4',
          300: '#5eead4',
          400: '#2dd4bf',
          500: '#14b8a6',
          600: '#0d9488', // Official PharmaSwitch Teal (Dosage Band)
          700: '#0f766e',
          800: '#115e59', // Official PharmaSwitch Deep Teal (Price Ink)
          900: '#134e4a',
          950: '#042f2e',
        },
        ps: {
          navy: '#0f172a',     // Primary Ink / Wordmark Navy
          dark: '#0b1120',     // Masthead & Active Invoice Header Navy
          ground: '#eef2f6',   // Cool Clinical Daylight Ground
          surface: '#ffffff',  // Coated-Board Work Surface
          recessed: '#f6f8fa', // Carton Flap / Input Well
          border: '#cfd8e3',   // Crisp 1px Structural Rule
          strong: '#b8c4d4',   // Emphasized Control / Stamp Border
          muted: '#526277',    // High-Contrast Secondary Ink (AA+)
        },
      },
      boxShadow: {
        'ps-card': '0 1px 2px rgba(11, 17, 32, 0.05)',
        'ps-elevated': '0 8px 20px -6px rgba(11, 17, 32, 0.12), 0 2px 4px -1px rgba(11, 17, 32, 0.05)',
        'ps-modal': '0 24px 48px -12px rgba(11, 17, 32, 0.28), 0 4px 12px -2px rgba(11, 17, 32, 0.12)',
      },
    },
  },
  plugins: [],
};
