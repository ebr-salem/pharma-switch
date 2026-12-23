/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Readex Pro"', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        bg: 'rgb(var(--color-bg-rgb) / <alpha-value>)',
        surface: {
          DEFAULT: 'rgb(var(--color-surface-rgb) / <alpha-value>)',
          elevated: 'rgb(var(--color-surface-rgb) / <alpha-value>)',
          subtle: 'rgb(var(--color-surface-subtle-rgb) / <alpha-value>)',
        },
        subtle: 'rgb(var(--color-surface-subtle-rgb) / <alpha-value>)',
        ink: {
          primary: 'rgb(var(--color-text-primary-rgb) / <alpha-value>)',
          secondary: 'rgb(var(--color-text-secondary-rgb) / <alpha-value>)',
          muted: 'rgb(var(--color-text-muted-rgb) / <alpha-value>)',
        },
        border: {
          DEFAULT: 'rgb(var(--color-border-rgb) / <alpha-value>)',
          strong: 'rgb(var(--color-border-strong-rgb) / <alpha-value>)',
        },
        primary: {
          DEFAULT: 'rgb(var(--color-primary-rgb) / <alpha-value>)',
          hover: 'rgb(var(--color-primary-hover-rgb) / <alpha-value>)',
          active: 'rgb(var(--color-primary-active-rgb) / <alpha-value>)',
          soft: 'rgb(var(--color-primary-soft-rgb) / <alpha-value>)',
          border: 'rgb(var(--color-primary-border-rgb) / <alpha-value>)',
        },
        secondary: 'rgb(var(--color-secondary-rgb) / <alpha-value>)',
        accent: {
          DEFAULT: 'rgb(var(--color-accent-rgb) / <alpha-value>)',
          soft: 'rgb(var(--color-warning-soft-rgb) / <alpha-value>)',
          border: 'rgb(var(--color-warning-border-rgb) / <alpha-value>)',
        },
        success: {
          DEFAULT: 'rgb(var(--color-success-rgb) / <alpha-value>)',
          soft: 'rgb(var(--color-success-soft-rgb) / <alpha-value>)',
          border: 'rgb(var(--color-success-border-rgb) / <alpha-value>)',
        },
        warning: {
          DEFAULT: 'rgb(var(--color-warning-rgb) / <alpha-value>)',
          soft: 'rgb(var(--color-warning-soft-rgb) / <alpha-value>)',
          border: 'rgb(var(--color-warning-border-rgb) / <alpha-value>)',
        },
        danger: {
          DEFAULT: 'rgb(var(--color-error-rgb) / <alpha-value>)',
          soft: 'rgb(var(--color-error-soft-rgb) / <alpha-value>)',
          border: 'rgb(var(--color-error-border-rgb) / <alpha-value>)',
        },
        info: {
          DEFAULT: 'rgb(var(--color-info-rgb) / <alpha-value>)',
          soft: 'rgb(var(--color-info-soft-rgb) / <alpha-value>)',
          border: 'rgb(var(--color-info-border-rgb) / <alpha-value>)',
        },
        // Compatibility aliases mapped strictly onto the Warm Limestone Dispensary palette
        brand: {
          50: '#eef6f5',
          100: '#dcece9',
          200: '#b7d5d2',
          300: '#8ab9b3',
          400: '#5a9992',
          500: '#2d7a72',
          600: '#115e59',
          700: '#0f4f4a',
          800: '#0c3f3b',
          900: '#09312e',
          950: '#062220',
        },
        ps: {
          navy: '#182024',
          dark: '#2c3a40',
          ground: '#f6f5f0',
          surface: '#ffffff',
          recessed: '#efede7',
          border: '#e2dfd7',
          strong: '#c9c5ba',
          muted: '#6b757a',
        },
      },
      borderRadius: {
        panel: '10px',
      },
      boxShadow: {
        'ps-card': '0 1px 2px rgba(24, 32, 36, 0.04)',
        'ps-elevated': '0 8px 24px -6px rgba(24, 32, 36, 0.10), 0 2px 6px -2px rgba(24, 32, 36, 0.05)',
        'ps-modal': '0 20px 44px -12px rgba(24, 32, 36, 0.22), 0 4px 12px -2px rgba(24, 32, 36, 0.08)',
      },
    },
  },
  plugins: [],
};
