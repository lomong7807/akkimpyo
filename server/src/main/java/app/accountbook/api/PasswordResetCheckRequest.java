package app.accountbook.api;

import io.swagger.v3.oas.annotations.media.Schema;

/** 비밀번호 재설정 링크의 확인(#507). 링크의 # 뒤에 있던 토큰이다. 빠진 값은 서비스가 본다. */
record PasswordResetCheckRequest(
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        String token) {

    /** 스프링이 요청 객체를 로그에 남길 때 토큰이 나가지 않게 한다. */
    @Override
    public String toString() {
        return "PasswordResetCheckRequest[]";
    }
}
