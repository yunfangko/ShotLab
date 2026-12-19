import { defineConfig } from 'vite'
export default defineConfig({
  base: './',
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/mediabunny/')) return 'video-decoder'
          if (id.includes('/node_modules/@mediapipe/')) return 'pose-landmarker'
        },
      },
    },
  },
})
