import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
// 앱 소스는 그대로 두고, 화면을 붙이는 마지막 줄과 라우터만 미리보기용으로 바꿔 빌드한다
export default defineConfig({
  root: import.meta.dirname, base: './', publicDir: false,
  resolve: { alias: { 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css': import.meta.dirname + '/font.css' } },
  plugins: [{
    name: 'preview', enforce: 'pre',
    transform(code, id) {
      if (!/web\/src\/(customer|partner|admin)\/main\.tsx$/.test(id)) return
      const out = code.replace("createRoot(document.getElementById('root')!).render(", 'export default () => (').replace(/^if \('serviceWorker'.*$/m, '')
        .replaceAll('BrowserRouter', 'MemoryRouter').replace('<MemoryRouter', '<MemoryRouter initialEntries={[(window as any).__start]}')
      if (out === code || !out.includes('export default () => (')) throw new Error('미리보기 변환 실패: ' + id)
      return out
    },
    // 요즘 브라우저는 woff2만 쓴다
    generateBundle(_, files) { for (const f of Object.keys(files)) if (f.endsWith('.woff')) delete files[f] },
  }, react()],
  build: { outDir: '../dist-preview', emptyOutDir: true, chunkSizeWarningLimit: 4000 },
})
