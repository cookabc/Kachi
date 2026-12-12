import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "prompt",
      manifest: {
        id: "/",
        name: "Kachi — Financial English",
        short_name: "Kachi",
        description: "Offline financial English practice in English and Chinese.",
        lang: "en-US",
        theme_color: "#fff6e9",
        background_color: "#fff6e9",
        display: "standalone",
        icons: [
          {
            src: "/icon-192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
          {
            src: "/icon.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any",
          },
        ],
      },
      workbox: {
        // Offline course switching should work in the original tab as soon
        // as installation finishes. Updates still wait for the user's prompt.
        clientsClaim: true,
        // Manifest icons are included by the plugin. Only cache the runtime
        // media, not the social preview or the obsolete icon in art/.
        globPatterns: ["**/*.{js,css,html,json,woff2,webp,mp3}", "apple-touch-icon.png"],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
      },
    }),
  ],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // Course and UI edits can reuse the cached React runtime. Both files
    // remain eager and are counted together by scripts/verify-build.mjs.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: "react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ }],
        },
      },
    },
  },
});
