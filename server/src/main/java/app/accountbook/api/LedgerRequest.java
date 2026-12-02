package app.accountbook.api;

import io.swagger.v3.oas.annotations.media.Schema;

/**
 * 장부 만들기와 이름 바꾸기의 본문(계약 2절, 3절, #610). 빠진 값과 글자 규칙은 서비스가 본다.
 * 글자가 아닌 값은 스프링이 {@code name}의 형식 오류로 알린다(ADR 002 2절).
 */
record LedgerRequest(@Schema(requiredMode = Schema.RequiredMode.REQUIRED, maxLength = 30) String name) {

    /** 스프링이 요청 객체를 로그에 남길 때 장부 이름(사람 이름이 들어가기도 한다)이 나가지 않게 한다(ADR 001 결정 10). */
    @Override
    public String toString() {
        return "LedgerRequest[]";
    }
}
