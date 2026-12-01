package app.accountbook.api;

import io.swagger.v3.oas.annotations.media.Schema;

/** 비밀번호 재설정 요청(#503). 빠진 값도 형식과 함께 서비스가 본다(P-101). */
record PasswordResetRequest(@Schema(requiredMode = Schema.RequiredMode.REQUIRED) String email) {

    /** 스프링이 요청 객체를 로그에 남길 때 이메일이 나가지 않게 한다. */
    @Override
    public String toString() {
        return "PasswordResetRequest[]";
    }
}
