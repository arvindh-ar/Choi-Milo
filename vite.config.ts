import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  let localFb: Record<string, string> = {};
  const fbConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(fbConfigPath)) {
    try {
      localFb = JSON.parse(fs.readFileSync(fbConfigPath, 'utf8'));
    } catch {
      localFb = {};
    }
  }

  return {
    define: {
      __FB_FALLBACK_CONFIG__: JSON.stringify({
        projectId: process.env.VITE_FIREBASE_PROJECT_ID || localFb.projectId || '',
        appId: process.env.VITE_FIREBASE_APP_ID || localFb.appId || '',
        apiKey: process.env.VITE_FIREBASE_API_KEY || localFb.apiKey || '',
        authDomain: process.env.VITE_FIREBASE_AUTH_DOMAIN || localFb.authDomain || '',
        firestoreDatabaseId:
          process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || localFb.firestoreDatabaseId || '(default)',
        storageBucket: process.env.VITE_FIREBASE_STORAGE_BUCKET || localFb.storageBucket || '',
        messagingSenderId:
          process.env.VITE_FIREBASE_MESSAGING_SENDER_ID || localFb.messagingSenderId || '',
      }),
    },
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
