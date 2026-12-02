import { defineConfig } from '@playwright/test'
import base, { baseURL, PORT, serverJar } from './playwright.config'

/*
 * 배포 빌드(web의 npm run build 결과 dist)로 도는 흐름(#703). tests/build/만 돌린다. 실행은 npm run test:build.
 * 개발 서버는 조각 나눔, 파일 이름, 첫 화면 JS의 묶음이 배포 빌드와 달라 "입력 화면이 열려 있으면 쌓는 코드가 이미 기기에 있다"를
 * 볼 수 없다(architect #102, PR #699).
 *
 * 개발 서버로 도는 흐름(playwright.config.ts)과 같은 포트(5180)와 같은 서버 jar 설정을 쓰므로 둘을 함께 돌리지 않고 차례로 돌린다.
 * 서버는 출처(WEB_ORIGIN)를 하나만 받아 다른 포트에 띄우면 로그인과 가입이 거절된다(ORIGIN_NOT_ALLOWED).
 * vite preview는 /api, /actuator를 개발 서버와 같이 8080으로 넘긴다(web/vite.config.ts의 server.proxy를 preview.proxy가 이어 쓴다).
 */
export default defineConfig({
  ...base,
  testDir: './tests/build',
  testIgnore: [],
  // 개발 서버로 도는 흐름의 결과(test-results/)를 지우지 않게 그 안의 따로 된 폴더에 둔다. CI는 test-results/를 통째로 올린다
  outputDir: './test-results/build',
  webServer: [
    serverJar,
    {
      // 배포와 같은 빌드(tsc -b && vite build). 빌드는 로컬에서 몇 초다
      command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
      cwd: '../web',
      url: baseURL,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
})
