package app.accountbook.auth;

/**
 * 다른 패키지의 테스트가 출처 거부의 1분 묶음(#598)을 저장시킨다. 운영에서는 매분 도는 작업과 서버가 내려갈 때만 저장하고, 테스트
 * 설정은 매분 작업을 끈다({@code HttpServerTest.NO_ORIGIN_REJECTION_FLUSH}).
 */
public final class SecurityAuditFlush {

    private SecurityAuditFlush() {
    }

    /** 끝난 1분들의 묶음을 저장한다. 매분 도는 작업과 같다. */
    public static void endedMinutes(SecurityAudit audit) {
        audit.flushOriginRejections();
    }

    /** 끝나지 않은 1분까지 모든 묶음을 저장한다. 서버가 내려갈 때와 같다. */
    public static void all(SecurityAudit audit) {
        audit.flushAllOriginRejections();
    }
}
