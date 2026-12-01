package app.accountbook.api;

import io.swagger.v3.oas.annotations.media.Schema;

/** 탈퇴 신청의 본문(#502). 빠진 값은 user가 본다. */
record WithdrawalRequest(
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED, format = "password", accessMode = Schema.AccessMode.WRITE_ONLY)
        String password) {

    /** 스프링이 요청 객체를 로그에 남길 때 값이 나가지 않게 한다. */
    @Override
    public String toString() {
        return "WithdrawalRequest[]";
    }
}
