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
          600: '#0d9488', // Official PharmaSwitch Teal
          700: '#0f766e',
          800: '#115e59', // Official PharmaSwitch Deep Teal
          900: '#134e4a',
          950: '#042f2e',
        },
        ps: {
          navy: '#0f172a',     // Official PharmaSwitch Wordmark Navy
          dark: '#0b1120',     // Official PharmaSwitch Dark Icon Navy
          ground: '#f4f6f8',   // Calm Clinical Daylight Ground
          surface: '#ffffff',  // Primary Work Surface
          recessed: '#f8fafc', // Input & Subtle Group Ground
          border: '#e2e8f0',   // Crisp 1px Structural Hairline
          muted: '#64748b',    // Accessible Secondary Text
        },
      },
      boxShadow: {
        'ps-card': '0 1px 2px rgba(15, 23, 42, 0.04), 0 1px 1px rgba(15, 23, 42, 0.02)',
        'ps-elevated': '0 8px 24px -4px rgba(11, 17, 32, 0.08), 0 2px 6px -1px rgba(11, 17, 32, 0.04)',
        'ps-modal': '0 20px 44px -8px rgba(11, 17, 32, 0.24), 0 4px 12px -2px rgba(11, 17, 32, 0.1)',
      },
    },
  },
  plugins: [],
};
