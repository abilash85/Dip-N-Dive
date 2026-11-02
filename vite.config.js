import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { readFileSync } from 'node:fs';

// Emits /sw.js with a fresh cache version and the list of built files to
// pre-cache, so the app opens instantly and keeps billing while offline.
function serviceWorker() {
  return {
    name: 'dnd-service-worker',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
      const files = Object.keys(bundle).filter(
        (f) => /\.(js|css)$/.test(f) || /-latin-\d00-normal-[\w-]+\.woff2$/.test(f),
      );
      const source = readFileSync(new URL('./src/sw.template.js', import.meta.url), 'utf8')
        .replace('__VERSION__', Date.now().toString(36))
        .replace('__ASSETS__', JSON.stringify(files.map((f) => '/' + f)));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
      },
    },
  };
}

export default defineConfig({
  plugins: [preact(), serviceWorker()],
  build: {
    target: 'es2019',
    cssCodeSplit: false,
    assetsInlineLimit: 0,
  },
});
