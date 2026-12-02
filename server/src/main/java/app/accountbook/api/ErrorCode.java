package app.accountbook.api;

import org.springframework.http.HttpStatus;

/**
 * 오류의 종류와 그 상태(ADR 002 5절). 추가만 하고 뜻을 바꾸거나 없애지 않는다.
 * 문구는 고정이다. 요청으로 받은 값을 넣지 않는다.
 */
enum ErrorCode {
    VALIDATION_FAILED(HttpStatus.BAD_REQUEST, "요청의 값이 규칙에 맞지 않는다"),
    MALFORMED_REQUEST(HttpStatus.BAD_REQUEST, "요청을 읽을 수 없다"),
    UNAUTHENTICATED(HttpStatus.UNAUTHORIZED, "유효한 access token이 없다"),
    INVALID_CREDENTIALS(HttpStatus.UNAUTHORIZED, "이메일 또는 비밀번호가 맞지 않다"),
    FORBIDDEN(HttpStatus.FORBIDDEN, "이 동작을 할 권한이 없다"),
    ORIGIN_NOT_ALLOWED(HttpStatus.FORBIDDEN, "다른 출처에서 왔거나 전용 헤더가 없는 요청이다"),
    /** 장부의 지난 구성원이다(ADR 009 결정 3, #612). 응답에 장부의 값을 넣지 않는다. 삭제된 장부의 구성원은 #614가 더한다. */
    NO_LONGER_MEMBER(HttpStatus.FORBIDDEN, "더 이상 이 장부의 구성원이 아니다"),
    NOT_FOUND(HttpStatus.NOT_FOUND, "대상을 찾을 수 없다"),
    METHOD_NOT_ALLOWED(HttpStatus.METHOD_NOT_ALLOWED, "이 경로에서 받지 않는 메서드다"),
    /** 낡은 version으로 고치려 했다. {@code current}가 있다. */
    STALE_VERSION(HttpStatus.CONFLICT, "요청의 version이 저장된 version과 다르다"),
    /** 그 id로 만들 수 없다. 이유를 구분할 수 없게 문구가 고정이다(ADR 006 결정 3). */
    ID_CONFLICT(HttpStatus.CONFLICT, "그 id로는 만들 수 없다"),
    /** 입력란과 무관한 상태 오류("이미 삭제된 거래" 등). */
    INVALID_STATE(HttpStatus.CONFLICT, "대상의 지금 상태로는 할 수 없다"),
    /** 계좌를 쓰는 거래(휴지통·취소 포함)가 있어 지울 수 없다(F-508). 화면은 숨기기를 안내한다. */
    ACCOUNT_HAS_TRANSACTIONS(HttpStatus.CONFLICT, "거래가 있는 계좌는 지울 수 없다"),
    /** 살아 있는 마지막 장부는 삭제하거나 나갈 수 없다(P-307, 계약 5절, #615). */
    LAST_LEDGER(HttpStatus.CONFLICT, "살아 있는 마지막 장부는 삭제하거나 나갈 수 없다"),
    /** 소유자는 소유권을 넘긴 뒤에만 나갈 수 있다(P-306, 계약 5절, #615). */
    OWNER_MUST_TRANSFER(HttpStatus.CONFLICT, "소유자는 소유권을 넘긴 뒤에만 나갈 수 있다"),
    /** 장부의 구성원이 정원(20명)이라 초대를 만들거나 참여할 수 없다(계약 5절, #616). */
    MEMBER_LIMIT_REACHED(HttpStatus.CONFLICT, "구성원이 가득 차 초대를 만들거나 참여할 수 없다"),
    /** 참여하려는 초대가 만료됐다(계약 5절, #617). */
    INVITE_EXPIRED(HttpStatus.CONFLICT, "참여하려는 초대가 만료됐다"),
    /** 참여하려는 초대가 취소됐다(계약 5절, #617). */
    INVITE_CANCELED(HttpStatus.CONFLICT, "참여하려는 초대가 취소됐다"),
    /** 더 이상 쓸 수 없는 초대다(장부 삭제, 소유권 이전, 초대한 사람의 탈퇴 유예, 내보내진 사람, 계약 5절, #617). */
    INVITE_UNUSABLE(HttpStatus.CONFLICT, "더 이상 쓸 수 없는 초대다"),
    PAYLOAD_TOO_LARGE(HttpStatus.CONTENT_TOO_LARGE, "요청 본문이 너무 크다"),
    UNSUPPORTED_MEDIA_TYPE(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "지원하지 않는 Content-Type이다"),
    TOO_MANY_REQUESTS(HttpStatus.TOO_MANY_REQUESTS, "요청이 많아 지금은 처리할 수 없다"),
    INTERNAL_ERROR(HttpStatus.INTERNAL_SERVER_ERROR, "서버에서 오류가 났다");

    private final HttpStatus status;
    private final String detail;

    ErrorCode(HttpStatus status, String detail) {
        this.status = status;
        this.detail = detail;
    }

    HttpStatus status() {
        return status;
    }

    String detail() {
        return detail;
    }

    /**
     * 프레임워크와 Tomcat이 상태로만 알린 오류의 종류. 밖으로 나가는 상태는 언제나 여기 있는 것이다.
     * 본문을 다 받지 못한 것(408)은 다시 보내면 될 수 있으므로 5xx로 답한다. code가 있는 4xx는 화면이 다시 보내지 않는다
     * (ADR 006 결정 6). 모르는 전송 방식(501)과 HTTP 버전(505)은 요청의 잘못이다.
     */
    static ErrorCode of(int status) {
        return switch (status) {
            case 401 -> UNAUTHENTICATED;
            case 403 -> FORBIDDEN;
            case 404 -> NOT_FOUND;
            case 405 -> METHOD_NOT_ALLOWED;
            case 413 -> PAYLOAD_TOO_LARGE;
            case 415 -> UNSUPPORTED_MEDIA_TYPE;
            case 408 -> INTERNAL_ERROR;
            case 501, 505 -> MALFORMED_REQUEST;
            default -> status >= 400 && status < 500 ? MALFORMED_REQUEST : INTERNAL_ERROR;
        };
    }
}
