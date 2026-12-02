package app.accountbook.common.deletionlog;

/**
 * 삭제 기록의 종류(ADR 008 결정 8, #140). 이름이 기록 파일에 그대로 들어가고 서명되므로 바꾸지 않는다. 종류를 더할 때는 끝에
 * 더하고, 다시 적용하는 쪽도 함께 만든다.
 */
public enum DeletionKind {

    /** 사람이 휴지통에서 거래를 완전히 지웠다(F-231, #45). 대상은 거래 id. */
    TRANSACTION_PURGE,

    /** 휴지통 30일 자동 삭제(#9). 대상은 거래 id. */
    TRANSACTION_AUTO_PURGE,

    /**
     * 장부 영구 삭제(P-308, 2단계). 대상은 장부 id. 그 기능이 아직 없어 부르는 곳이 없다. 장부 삭제를 만들 때 기록 호출을
     * 더한다(#609). 탈퇴 영구 삭제가 함께 지우는 장부는 {@link #WITHDRAWAL_PURGE}를 다시 적용할 때 같이 지워지므로
     * 따로 쓰지 않는다.
     */
    LEDGER_PURGE,

    /** 탈퇴 신청(#502). 대상은 사용자 id이고 시각은 접수 시각이다. 다시 적용할 때 30일 유예는 이 시각부터 센다. */
    WITHDRAWAL_REQUEST,

    /** 탈퇴 취소(#505, 유예 중 로그인). 대상은 사용자 id. */
    WITHDRAWAL_CANCEL,

    /** 탈퇴 영구 삭제(#506). 대상은 사용자 id. */
    WITHDRAWAL_PURGE
}
