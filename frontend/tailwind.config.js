/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'monospace'],
      },
      colors: {
        surface: {
          DEFAULT: '#f7f7f5',
          dark: '#0a0a0b',
        },
        panel: {
          DEFAULT: '#ffffff',
          dark: '#111113',
        },
        ink: {
          DEFAULT: '#111111',
          dark: '#f4f4f5',
        },
        muted: {
          DEFAULT: '#666666',
          dark: '#9ca3af',
        },
      },
      keyframes: {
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
        'fade-in-up': 'fadeInUp 0.28s cubic-bezier(0.16, 1, 0.3, 1) both',
        'progress-slide': 'progressSlide 1.4s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
