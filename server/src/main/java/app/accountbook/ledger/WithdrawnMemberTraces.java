package app.accountbook.ledger;

import java.util.UUID;

/**
 * 탈퇴 영구 삭제(#109, F-020 (2), ADR 007 결정 5)에서 공유 장부에 남는 거래와 변경 이력의, 그 사용자를 가리키는 값을 비운다.
 * ledger가 선언하고 transaction이 구현한다(ADR 004 결정 5). {@link WithdrawnMembers}만 부른다. 트랜잭션을 열지 않고 부른 쪽의
 * 트랜잭션에 참여하며, 권한을 확인하지 않는다.
 */
public interface WithdrawnMemberTraces {

    /**
     * 그 사용자를 가리키는 값을 장부를 가리지 않고 모두 비운다. 그런 값은 그 사람이 구성원이었던 장부에만 생기므로, 이미 나갔거나
     * 내보내진 장부도 구성원 기록 없이 함께 비워진다. 거래의 {@code version}은 올리지 않고 이력을 더하지 않는다(ADR 006 결정 3).
     */
    Cleared clear(UUID userId);

    /**
     * 비운 행의 수. 값은 로그에 남기지 않고 이 수만 남긴다.
     *
     * @param createdBy 만든 사람을 비운 거래
     * @param paidBy    결제한 사람을 비운 거래
     * @param logActors 누가와 기기 값을 비운 이력 행(그 사람이 남긴 행)
     * @param logValues 전후 값 안의 {@code createdBy}, {@code paidBy}를 비운 이력 행
     */
    record Cleared(int createdBy, int paidBy, int logActors, int logValues) {
    }
}
