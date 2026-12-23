import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

const page = (f: string) => resolve(import.meta.dirname, 'web', f)
export default defineConfig({
  root: 'web',
  plugins: [react(), {
    name: 'mpa', // 개발 서버에서도 /partner/*, /admin/* 를 각 HTML로 연결
    configureServer(s) {
      s.middlewares.use((req, _res, next) => {
        const m = /^\/(partner|admin)(\/[^.]*)?(\?.*)?$/.exec(req.url ?? '')
        if (m) req.url = `/${m[1]}.html`
        next()
      })
    },
  }],
  build: { outDir: '../dist', emptyOutDir: true, assetsInlineLimit: 0, rollupOptions: { input: { index: page('index.html'), partner: page('partner.html'), admin: page('admin.html') } } },
  server: { port: 5173, proxy: { '/api': { target: 'http://localhost:4000', configure: (p) => p.on('proxyReq', (r) => r.removeHeader('origin')) } } },
})
