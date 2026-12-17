import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        pine: {
          950: '#071a14',
          900: '#0d2b22',
          800: '#134033',
          700: '#1a5645',
          600: '#24735c',
        },
        cranberry: {
          700: '#8f1d2c',
          600: '#b42337',
          500: '#d43349',
          100: '#fce8eb',
        },
        gold: {
          500: '#d4a24c',
          400: '#e4ba6c',
          100: '#fbf3e2',
        },
        frost: {
          50: '#f8fafc',
          100: '#f1f5f9',
          200: '#e2e8f0',
        },
      },
      fontFamily: {
        sans: ['var(--font-plus-jakarta)', 'system-ui', 'sans-serif'],
        display: ['var(--font-fraunces)', 'Georgia', 'serif'],
      },
    },
  },
  plugins: [],
};

export default config;
