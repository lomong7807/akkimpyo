package app.accountbook.api;

import io.swagger.v3.oas.annotations.media.Schema;

/** 비밀번호 재설정의 새 비밀번호 저장(#507). 빠진 값과 규칙은 서비스가 모아 본다. */
record PasswordResetConfirmRequest(
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        String token,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED, format = "password", accessMode = Schema.AccessMode.WRITE_ONLY)
        String newPassword) {

    /** 스프링이 요청 객체를 로그에 남길 때 토큰과 비밀번호가 나가지 않게 한다. */
    @Override
    public String toString() {
        return "PasswordResetConfirmRequest[]";
    }
}
