/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'monospace'],
      },
      colors: {
        surface: '#faf9f6',
        ink: '#111827',
        accent: {
          DEFAULT: '#2563eb',
          hover: '#1d4ed8',
          soft: '#eff6ff',
        },
      },
      keyframes: {
        sheetLeft: {
          '0%, 100%': { transform: 'translate(-22px, 6px) rotate(-8deg)' },
          '50%': { transform: 'translate(-2px, 0px) rotate(-1deg)' },
        },
        sheetRight: {
          '0%, 100%': { transform: 'translate(22px, 6px) rotate(8deg)' },
          '50%': { transform: 'translate(2px, 0px) rotate(1deg)' },
        },
        sheetPulse: {
          '0%, 100%': { transform: 'scale(1)', opacity: '0.96' },
          '50%': { transform: 'scale(1.03)', opacity: '1' },
        },
        fadeInUp: {
          '0%': { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        progressSlide: {
          '0%': { transform: 'translateX(-100%)' },
          '100%': { transform: 'translateX(250%)' },
        },
      },
      animation: {
        'sheet-left': 'sheetLeft 4.2s ease-in-out infinite',
        'sheet-right': 'sheetRight 4.2s ease-in-out infinite',
        'sheet-pulse': 'sheetPulse 4.2s ease-in-out infinite',
        'fade-in-up': 'fadeInUp 0.35s ease-out both',
        'progress-slide': 'progressSlide 1.4s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
