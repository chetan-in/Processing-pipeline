/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        serif: ['"Instrument Serif"', '"Times New Roman"', 'Times', 'serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'monospace'],
      },
      colors: {
        surface: {
          DEFAULT: '#f7f7f5',
          dark: '#000000',
        },
        panel: {
          DEFAULT: '#ffffff',
          dark: '#0a0a0c',
        },
        ink: {
          DEFAULT: '#111111',
          dark: '#ffffff',
        },
        muted: {
          DEFAULT: '#666666',
          dark: '#9a9a9a',
        },
        accent: {
          DEFAULT: '#2563eb',
          hover: '#1d4ed8',
          soft: '#eff6ff',
        },
      },
      keyframes: {
        fadeInUp: {
          '0%': { opacity: '0', transform: 'translateY(10px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        inMask: {
          '0%': { opacity: '0', transform: 'translateY(42%)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        inSoft: {
          '0%': { opacity: '0', transform: 'translateY(14px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        inScale: {
          '0%': { opacity: '0', transform: 'scale(0.92)' },
          '100%': { opacity: '1', transform: 'scale(1)' },
        },
        inEm: {
          '0%': { opacity: '0.35', filter: 'blur(4px)' },
          '100%': { opacity: '1', filter: 'blur(0px)' },
        },
        progressSlide: {
          '0%': { transform: 'translateX(-100%)' },
          '100%': { transform: 'translateX(250%)' },
        },
      },
      animation: {
        'fade-in-up': 'fadeInUp 0.35s cubic-bezier(0.16, 1, 0.3, 1) both',
        'progress-slide': 'progressSlide 1.4s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
