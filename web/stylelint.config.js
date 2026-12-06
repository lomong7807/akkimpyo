// 화면 CSS(*.module.css)가 디자인 토큰만 쓰는지 npm run lint에서 본다. 규칙과 예외의 이유는
// docs/dev/frontend-conventions.md 3절에 있다. tokens.css와 전역 스타일(src/styles/)은 값을 정의하는 곳이라
// package.json의 lint가 넘기는 파일(src/**/*.module.css)에 들지 않는다.
// 같은 기준을 더 넓게(전역 스타일, rem, 색 이름까지) 보는 테스트는 tests/css-token-rules.test.ts다.

// 직접 쓰는 px 값. 0과 1px 선(-1px 포함)만 허용한다. 미디어·컨테이너 쿼리의 조건은 선언이 아니라 이 규칙이 보지 않는다.
const pxOtherThanHairline = /(?<![\w.#-])-?(?!(?:0|1)px\b)\d*\.?\d+px\b/

const see = '(docs/dev/frontend-conventions.md 3절)'

export default {
  rules: {
    'color-no-hex': [true, { message: `색은 tokens.css의 --color-* 변수로 쓴다 ${see}` }],
    'color-named': ['never', { message: (name) => `색 이름 ${name} 대신 tokens.css의 --color-* 변수를 쓴다 ${see}` }],
    'function-disallowed-list': [
      ['rgb', 'rgba', 'hsl', 'hsla', 'hwb', 'lab', 'lch', 'oklab', 'oklch', 'color', 'color-mix'],
      { message: (name) => `색 함수 ${name}() 대신 tokens.css의 --color-* 변수를 쓴다 ${see}` },
    ],
    // 움직임 시간도 토큰만 쓴다(guide 7.7). 처리 중 원의 800ms도 --motion-spinner-duration에 있다
    'unit-disallowed-list': [['ms', 's'], { message: `시간은 tokens.css의 --motion-* 변수로 쓴다(guide 7.7) ${see}` }],
    'declaration-property-value-disallowed-list': [
      { '/.*/': [pxOtherThanHairline] },
      {
        message: (property, value) =>
          `${property}: ${value} — px 값은 tokens.css 변수로 쓴다. 0과 1px 선만 직접 쓴다 ${see}`,
      },
    ],
  },
}
