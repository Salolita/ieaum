import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { pdfAssets } from './erae-tori/pdf-assets.ts';

export default defineConfig({
  plugins: [react(), tailwindcss(), pdfAssets()],
  build: { rollupOptions: { input: { home: 'index.html', contact: 'contact/index.html', management: 'management/index.html', controlCenter: 'management/control-center/index.html', panel: 'panel/index.html', account: 'account/index.html', brandHub: 'brand-hub/index.html', eraeTori: 'erae-tori/index.html', liveCodeAuth: 'live-code-auth/index.html', uniLudo: 'uni-ludo/index.html', andaz:'andaz/index.html', talent:'talent/index.html', notes:'notes/index.html' } } },
});
