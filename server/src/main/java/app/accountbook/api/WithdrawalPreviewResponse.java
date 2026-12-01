package app.accountbook.api;

import app.accountbook.user.WithdrawalLedger;
import app.accountbook.user.WithdrawalPreview;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/**
 * 탈퇴 사전 검사의 응답(#502, M-05). 남의 장부의 구성원 자격은 어느 목록에도 없다.
 *
 * @param blockingLedgers 다른 구성원이 있는 내 장부. 비어 있지 않으면 탈퇴할 수 없다
 * @param soloLedgers 나만 있는 장부. 영구 삭제 때 함께 지워진다
 * @param lastDay 지금 신청하면 받을 마지막 취소 가능일(서울 날짜)
 */
record WithdrawalPreviewResponse(List<AffectedLedger> blockingLedgers, List<AffectedLedger> soloLedgers,
                                 LocalDate lastDay) {

    static WithdrawalPreviewResponse of(WithdrawalPreview preview) {
        return new WithdrawalPreviewResponse(preview.blockingLedgers().stream().map(AffectedLedger::of).toList(),
                preview.soloLedgers().stream().map(AffectedLedger::of).toList(), preview.lastDay());
    }

    /** 장부 이름은 로그에 남기지 않는다. */
    @Override
    public String toString() {
        return "WithdrawalPreviewResponse[]";
    }

    /** @param memberCount 나를 포함한 구성원 수 */
    record AffectedLedger(UUID id, String name, long memberCount) {

        static AffectedLedger of(WithdrawalLedger ledger) {
            return new AffectedLedger(ledger.id(), ledger.name(), ledger.memberCount());
        }

        @Override
        public String toString() {
            return "AffectedLedger[id=" + id + "]";
        }
    }
}
