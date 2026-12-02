package app.accountbook.api;

import app.accountbook.ledger.LedgerRole;
import app.accountbook.user.LedgerMemberProfile;
import io.swagger.v3.oas.annotations.media.Schema;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * 장부 구성원 한 사람(계약 3절 {@code Member}, #613). {@code id}는 사용자 id다.
 *
 * @param email    요청한 사람이 소유자일 때만 값이 있고 아니면 {@code null}(F-809)
 * @param joinedAt 그 장부에 들어온 때(UTC, 밀리초까지)
 */
record MemberResponse(UUID id, String displayName, LedgerRole role, @Nullable String email, String joinedAt) {

    static MemberResponse of(LedgerMemberProfile member) {
        return new MemberResponse(member.id(), member.displayName(), member.role(), member.email(),
                TransactionResponse.serverTime(member.joinedAt()));
    }

    /** 스프링이 응답 객체를 로그에 남길 때 이름과 이메일이 나가지 않게 한다(ADR 001 결정 10). */
    @Override
    public String toString() {
        return "MemberResponse[]";
    }

    @Schema(name = "MemberItems")
    record Items(List<MemberResponse> items) {

        @Override
        public String toString() {
            return "MemberResponse.Items[]";
        }
    }
}
