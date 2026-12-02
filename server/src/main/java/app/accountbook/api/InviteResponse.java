package app.accountbook.api;

import app.accountbook.ledger.LedgerInvite;
import app.accountbook.ledger.LedgerRole;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.List;
import java.util.UUID;

/**
 * 장부 초대 하나(계약 3절 {@code Invite}, #616). 소유자만 받는다. 링크는 화면이 {@code (서비스 주소)/invite#<token>}으로 만든다.
 *
 * @param token       링크의 {@code #} 뒤 값(base64url 43자)
 * @param code        영문 대문자와 숫자 8자리
 * @param expiresAt   이 시각부터 쓸 수 없다(UTC, 밀리초까지). 만든 시각 + 1·7·30일(24시간 단위)
 * @param createdAt   만든 때(UTC, 밀리초까지)
 * @param joinedCount 이 초대로 참여한 사람 수
 */
record InviteResponse(UUID id, @Schema(allowableValues = {"MEMBER", "VIEWER"}) LedgerRole role, String token,
                      String code, String expiresAt, String createdAt, int joinedCount) {

    static InviteResponse of(LedgerInvite invite) {
        return new InviteResponse(invite.getId(), invite.getRole(), invite.getToken(), invite.getCode(),
                TransactionResponse.serverTime(invite.getExpiresAt()),
                TransactionResponse.serverTime(invite.getCreatedAt()), invite.getJoinedCount());
    }

    /** 스프링이 응답 객체를 로그에 남길 때 토큰과 코드가 나가지 않게 한다(ADR 009 결정 7, ADR 001 결정 10). */
    @Override
    public String toString() {
        return "InviteResponse[]";
    }

    @Schema(name = "InviteItems")
    record Items(List<InviteResponse> items) {

        @Override
        public String toString() {
            return "InviteResponse.Items[]";
        }
    }
}
