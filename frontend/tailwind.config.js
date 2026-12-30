/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          950: '#060f1e',
          900: '#0a1628',
          850: '#0f2038',
          800: '#13294b',
          700: '#1b3a68',
          600: '#254e8a',
        },
        command: {
          blue: '#1d4ed8',
          accent: '#3b82f6',
          cyan: '#0ea5e9',
        },
      },
      fontFamily: {
        sans: [
          'Inter',
          'Noto Sans Kannada',
          'Noto Sans Devanagari',
          'Segoe UI',
          'system-ui',
          '-apple-system',
          'sans-serif',
        ],
        mono: ['JetBrains Mono', 'Consolas', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
};
