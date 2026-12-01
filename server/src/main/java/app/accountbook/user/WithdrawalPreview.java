package app.accountbook.user;

import java.time.LocalDate;
import java.util.List;

/**
 * 탈퇴 사전 검사(#502, M-05). 남의 장부의 구성원 자격은 어느 목록에도 없다. 영구 삭제 때 구성원에서만 빠진다(P-110).
 *
 * @param blockingLedgers 다른 구성원이 있는 내 장부. 하나라도 있으면 탈퇴할 수 없다
 * @param soloLedgers 나만 있는 장부. 영구 삭제 때 함께 지워진다
 * @param lastDay 지금 신청하면 받을 마지막 취소 가능일(서울 날짜)
 */
public record WithdrawalPreview(List<WithdrawalLedger> blockingLedgers, List<WithdrawalLedger> soloLedgers,
                                LocalDate lastDay) {
}
