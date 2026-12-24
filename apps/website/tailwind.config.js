/** @type {import('tailwindcss').Config} */
module.exports = {
  presets: [require('@edusphere/config/tailwind-preset')],
  content: ['./src/**/*.{ts,tsx}', '../../packages/ui/src/**/*.{ts,tsx}'],
};
