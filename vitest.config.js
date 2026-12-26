import { defineConfig } from 'vitest/config';

/* 순수 로직(파서·리포트·i18n·PWA 계약) 단위 테스트 — 브라우저 없이 node 에서 실행 */
export default defineConfig({
  // 이 실행 환경에는 /etc/hosts 가 없어 Vite 가 localhost 를 못 찾는다 → 127.0.0.1 로 고정
  server: { host: '127.0.0.1' },
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.js'],
  },
});
