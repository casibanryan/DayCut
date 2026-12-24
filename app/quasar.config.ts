import { defineConfig } from '#q-app';

export default defineConfig(() => ({
  boot: ['fonts'],
  css: ['app.css'],
  extras: [],
  build: {
    target: { browser: ['es2022', 'safari16.4', 'chrome94'] },
    typescript: { strict: true, vueShim: true },
    vueRouterMode: 'hash',
  },
  devServer: {
    open: false,
    port: 9000,
    fs: { allow: ['..'] },
    // The phone app calls these sites directly, see src/services/music.ts.
    proxy: {
      '/proxy/incompetech': { target: 'https://incompetech.com', changeOrigin: true, rewrite: (p: string) => p.replace('/proxy/incompetech', '') },
      '/proxy/apple': { target: 'https://rss.marketingtools.apple.com', changeOrigin: true, rewrite: (p: string) => p.replace('/proxy/apple', '') },
    },
  },
  framework: {
    iconSet: 'svg-material-symbols-rounded',
    config: {
      brand: { primary: '#ffb627', dark: '#1d2733', negative: '#d8432f', positive: '#2f8f78' },
      notify: { position: 'top', timeout: 3500 },
    },
    plugins: ['Dialog', 'Notify'],
  },
  animations: [],
  capacitor: { hideSplashscreen: false },
}));
