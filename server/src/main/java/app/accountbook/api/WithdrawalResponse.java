package app.accountbook.api;

import java.time.LocalDate;

/**
 * 탈퇴 신청의 응답(#502).
 *
 * @param lastDay 마지막 취소 가능일(서울 날짜). 이날이 끝날 때까지 다시 로그인하면 탈퇴가 취소된다(P-110)
 */
record WithdrawalResponse(LocalDate lastDay) {
}
