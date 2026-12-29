package app.accountbook.transaction;

import app.accountbook.ledger.WithdrawnMemberTraces;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * 탈퇴한 사용자를 가리키는 거래와 이력의 값을 비운다(#109, ADR 007 결정 5). 부른 쪽의 트랜잭션에 참여한다.
 *
 * <p>대상 장부를 따로 찾지 않고 사용자 id로 모든 행을 본다. 그 사람을 가리키는 값은 그 사람이 구성원이었던 장부에만 생기므로
 * (쓰기와 결제한 사람 고르기는 구성원만 된다), 지난 구성원 기록(2단계) 없이도 이미 나갔거나 내보내진 장부까지 빠짐없이 비운다.
 * 사용자 id로 찾는 인덱스가 없어 거래와 이력 표를 처음부터 끝까지 읽는다. 하루 한 번 탈퇴 영구 삭제에서만 부른다.
 *
 * <p>거래를 이력보다 먼저 비운다. 그 거래를 고치는 요청이 행을 잠그고 있으면 그 커밋을 기다리므로, 이어서 이력을 비우는 문장이
 * 그 요청이 남긴 이력 행까지 본다(READ COMMITTED는 문장마다 새 시점이다).
 */
@Component
class TransactionWithdrawnMemberTraces implements WithdrawnMemberTraces {

    private final TransactionPurgeRepository purgeRepository;

    TransactionWithdrawnMemberTraces(TransactionPurgeRepository purgeRepository) {
        this.purgeRepository = purgeRepository;
    }

    @Override
    public Cleared clear(UUID userId) {
        int createdBy = purgeRepository.clearCreatedBy(userId);
        int paidBy = purgeRepository.clearPaidBy(userId);
        int logActors = purgeRepository.clearLogActor(userId);
        int logValues = purgeRepository.clearLogValues(userId.toString());
        return new Cleared(createdBy, paidBy, logActors, logValues);
    }
}
