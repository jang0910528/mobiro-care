import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import { rewriteUrl } from './shared/path.ts'

const page = (f: string) => resolve(import.meta.dirname, 'web', f)
export default defineConfig({
  root: 'web',
  plugins: [react(), {
    name: 'mpa', // 개발 서버에서도 /partner/*, /admin/*, /check/*, /care/* 를 각 HTML로 연결
    configureServer(s) {
      s.middlewares.use((req, _res, next) => {
        const m = /^\/(partner|admin|check\/admin|check\/expert|check|care\/partner|care)(\/[^.]*)?(\?.*)?$/.exec(req.url ?? '')
        if (m && !/^\/(check|care)\/api\//.test(req.url!)) req.url = m[1] === 'check/expert' ? '/check-pro.html' : m[1] === 'care' ? '/index.html' : `/${m[1].split('/').pop()}.html`
        else req.url = rewriteUrl(req)
        next()
      })
    },
  }],
  // CHECK 화면이 부르는 파일은 모두 /check 아래에 둔다. 스크립트와 스타일은 제 자리를 기준으로 찾는다
  experimental: { renderBuiltUrl: (file, { hostId, hostType }) => hostType !== 'html' ? { relative: true } : /check(-pro)?\.html$/.test(hostId) ? '/check/' + file : '/' + file },
  build: { outDir: '../dist', emptyOutDir: true, assetsInlineLimit: 0, rollupOptions: { input: { index: page('index.html'), partner: page('partner.html'), admin: page('admin.html'), check: page('check.html'), pro: page('check-pro.html') } } },
  server: { port: 5173, proxy: { '/api': { target: 'http://localhost:4000', configure: (p) => p.on('proxyReq', (r) => r.removeHeader('origin')) } } },
})
