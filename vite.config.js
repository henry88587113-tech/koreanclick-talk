import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages 프로젝트 사이트(https://henry88587113-tech.github.io/koreanclick-talk/) —
// 상대 경로(base './')로 빌드해 어디에 올려도 동작하게 한다.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: 'dist',
    target: 'es2019',
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
  },
});
