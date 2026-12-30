import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

const page = (f: string) => resolve(import.meta.dirname, 'web', f)
export default defineConfig({
  root: 'web',
  plugins: [react(), {
    name: 'mpa', // 개발 서버에서도 주소와 경로에 맞는 HTML로 연결. CHECK은 check.localhost:5173
    configureServer(s) {
      s.middlewares.use((req, _res, next) => {
        const check = /^check\./.test(req.headers.host ?? ''), m = /^\/(partner|admin|expert)?(?:\/[^.@]*)?(?:\?.*)?$/.exec(req.url ?? '')
        if (m && !/^\/(api|src|node_modules|assets)\//.test(req.url!)) req.url = `/${m[1] === 'expert' ? 'check-pro' : m[1] ?? (check ? 'check' : 'index')}.html`
        next()
      })
    },
  }],
  build: { outDir: '../dist', emptyOutDir: true, assetsInlineLimit: 0, rollupOptions: { input: { index: page('index.html'), partner: page('partner.html'), admin: page('admin.html'), check: page('check.html'), pro: page('check-pro.html') } } },
  server: { port: 5173, proxy: { '/api': { target: 'http://localhost:4000', configure: (p) => p.on('proxyReq', (r) => r.removeHeader('origin')) } } },
})
