// Used only to regenerate styles/tailwind.css (see README.md), not loaded by the page.
export default {
  darkMode: 'class',
  content: ['./index.html', './src/*.js'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace']
      },
      colors: {
        obsidian: '#060a13',
        panel: '#0d1424',
        surface: '#131d33'
      }
    }
  }
};
