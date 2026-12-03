package app.accountbook.api;

import app.accountbook.ledger.LedgerAutoPurge;
import app.accountbook.ledger.LedgerRole;
import app.accountbook.ledger.LedgerSummary;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;

/**
 * 장부 하나(계약 2절 {@code Ledger}, #610). {@code role}은 요청한 사람의 역할이다. 살아 있는 장부는 {@code deletedAt}과
 * {@code purgeAt}이 {@code null}이다.
 *
 * @param role      화면은 모르는 값을 보기 전용처럼 다룬다(#30)
 * @param deletedAt 삭제한 때(UTC, 밀리초까지, #614)
 * @param purgeAt   이 시각 뒤 첫 영구 삭제 작업(매일 04:15 서울)이 지운다(UTC, 밀리초까지). 삭제한 때 + 30일
 */
record LedgerResponse(UUID id, String name, LedgerRole role, long memberCount, @Nullable String deletedAt,
                      @Nullable String purgeAt) {

    static LedgerResponse of(LedgerSummary ledger) {
        Instant deletedAt = ledger.deletedAt();
        return new LedgerResponse(ledger.id(), ledger.name(), ledger.role(), ledger.memberCount(),
                deletedAt == null ? null : TransactionResponse.serverTime(deletedAt),
                deletedAt == null ? null : TransactionResponse.serverTime(deletedAt.plus(LedgerAutoPurge.RETENTION)));
    }

    /** 스프링이 응답 객체를 로그에 남길 때 장부 이름이 나가지 않게 한다(ADR 001 결정 10). */
    @Override
    public String toString() {
        return "LedgerResponse[]";
    }

    @Schema(name = "LedgerItems")
    record Items(List<LedgerResponse> items) {

        @Override
        public String toString() {
            return "LedgerResponse.Items[]";
        }
    }
}
