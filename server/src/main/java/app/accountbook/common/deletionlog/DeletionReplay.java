package app.accountbook.common.deletionlog;

import java.time.LocalDate;
import java.util.Set;
import java.util.UUID;

/**
 * 삭제 기록 한 줄을 복원된 DB에 다시 적용한다(#140). common이 선언하고 transaction과 auth가 서버의 정리 작업과 같은 코드 경로로
 * 구현한다(LedgerContentPurge와 같은 방식). {@link DeletionLogReplay}만 부른다. 부른 쪽의 트랜잭션에 참여하고 권한을 보지 않는다.
 */
public interface DeletionReplay {

    Set<DeletionKind> kinds();

    /** 대상 id가 이 구현이 다루는 행(거래, 사용자)으로 있는가. 종류가 맞지 않는 줄을 가려낸다. */
    boolean holds(UUID targetId);

    /** {@link #holds}가 참일 때만 부른다. 이미 그 상태면 바꾸지 않는다. {@code today}(서울)로 탈퇴 유예가 끝났는지 본다. */
    Outcome apply(DeletionRecord record, LocalDate today);

    /** 한 줄의 결과와 명령이 보이는 글. */
    enum Outcome {
        APPLIED("적용함"),
        ALREADY("이미 그 상태라 건너뜀"),
        REFUSED("지금 상태로는 적용할 수 없어 건너뜀(탈퇴 유예 중이 아니거나 다른 구성원이 있는 장부)"),
        MISSING("대상이 없어 건너뜀(이미 지워졌거나 백업에 없음)"),
        MISMATCH("종류가 맞지 않는 대상이라 건너뜀"),
        UNSUPPORTED("다시 적용하는 곳이 없어 건너뜀(장부 영구 삭제는 #609)"),
        FAILED("실패해 건너뜀(로그 참고)");

        public final String label;

        Outcome(String label) {
            this.label = label;
        }
    }
}
