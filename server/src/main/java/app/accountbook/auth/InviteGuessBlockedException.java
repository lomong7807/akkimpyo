package app.accountbook.auth;

/**
 * 초대 추측이 막힌 동안의 보기·참여(#617, {@link InviteGuessGuard}). API는 429 {@code TOO_MANY_REQUESTS}와
 * {@code Retry-After}(막힘이 끝날 때까지의 초)로 답한다. 막힌 것이 계정인지 IP인지는 알리지 않는다.
 */
public class InviteGuessBlockedException extends RuntimeException {

    private final long retryAfterSeconds;

    InviteGuessBlockedException(long retryAfterSeconds) {
        super("초대 확인이 잠시 막혔어요.");
        this.retryAfterSeconds = retryAfterSeconds;
    }

    public long retryAfterSeconds() {
        return retryAfterSeconds;
    }
}
