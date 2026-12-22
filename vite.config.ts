import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// GitHub Pages 项目站点：部署在 https://<user>.github.io/jjencode-decoder/
const BASE = '/jjencode-decoder/'

export default defineConfig({
  base: BASE,
  plugins: [react()],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    // antd 属于 UI 库，体积固有；调高阈值避免构建日志反复告警
    chunkSizeWarningLimit: 2000,
  },
})
