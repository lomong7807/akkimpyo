package app.accountbook.user;

import app.accountbook.ledger.WithdrawalStanding;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * 소유권 넘기기(#685, #753)의 받는 사람 사용자 행 잠금과 탈퇴 유예 확인, 나가기·내보내기(#751)와 장부 삭제(#614)의
 * 사용자 행 잠금. 부른 쪽의 트랜잭션에 참여한다.
 */
@Component
class UserWithdrawalStanding implements WithdrawalStanding {

    private final UserRepository userRepository;

    UserWithdrawalStanding(UserRepository userRepository) {
        this.userRepository = userRepository;
    }

    @Override
    public boolean lockPending(UUID userId) {
        return userRepository.lockWithdrawalPending(userId).orElse(false);
    }

    @Override
    public void lockForExit(UUID userId) {
        userRepository.lockForMemberExit(userId);
    }
}
