/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          950: '#071426',
          900: '#0B1F3A',
          800: '#123159',
          700: '#1B467C',
        },
        teal: {
          700: '#0F766E',
          600: '#0D9488',
          500: '#14B8A6',
          400: '#2DD4BF',
        },
        softblue: {
          50: '#F0F6FC',
          100: '#E1EEF9',
          200: '#C4DDF4',
          300: '#93C5FD',
        },
      },
    },
  },
  plugins: [],
};
