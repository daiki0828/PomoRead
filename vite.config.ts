import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      path: 'path-browserify',
    },
  },
  test: {
    environment: 'happy-dom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    // `npm run test:coverage` で、テストがコードのどれだけを通るかを測る（結果は coverage/ に出る）
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/test/**', 'src/**/*.d.ts', 'src/main.tsx'],
      reporter: ['text-summary', 'text', 'html'],
    },
    // 見た目の指定を確かめるテスト（tabBarCss.test.ts）が index.css の中身を読めるようにする
    // （初期設定では、テストの中の CSS は空になる）
    css: { include: [/index\.css/] },
  },
})
