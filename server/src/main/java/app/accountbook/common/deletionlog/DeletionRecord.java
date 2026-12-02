package app.accountbook.common.deletionlog;

import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

/**
 * 삭제 기록 한 건: 종류, 대상 id, 시각(ADR 008 결정 8). 내용 값과 그 일을 한 사람의 id를 담을 칸이 없다.
 *
 * @param at 그 일이 DB에 적힌 시각. 탈퇴 신청이면 접수 시각({@code users.withdrawal_requested_at})과 같다
 */
public record DeletionRecord(DeletionKind kind, UUID targetId, Instant at) {

    public DeletionRecord {
        Objects.requireNonNull(kind, "kind");
        Objects.requireNonNull(targetId, "targetId");
        Objects.requireNonNull(at, "at");
    }
}
