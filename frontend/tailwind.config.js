/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          950: '#071024',
          900: '#0B1730',
          800: '#13264B',
          700: '#1E3A6E',
          600: '#334E7D',
        },
        teal: {
          800: '#0C5F57',
          700: '#0D7D72',
          600: '#0F9D8F',
          500: '#12B8A6',
          400: '#2DD4BF',
          100: '#CCFBF1',
          50: '#F0FDFA',
        },
        surface: '#F7FAFC',
        softblue: {
          50: '#F7FAFC',
          100: '#EBF3FA',
          200: '#D4E4F4',
          300: '#93C5FD',
        },
      },
    },
  },
  plugins: [],
};
