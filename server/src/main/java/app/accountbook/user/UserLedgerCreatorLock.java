package app.accountbook.user;

import app.accountbook.ledger.LedgerCreatorLock;
import java.util.UUID;
import org.springframework.stereotype.Component;

/** 장부 만들기(#664)의 요청자 사용자 행 잠금. 부른 쪽의 트랜잭션에 참여한다. */
@Component
class UserLedgerCreatorLock implements LedgerCreatorLock {

    private final UserRepository userRepository;

    UserLedgerCreatorLock(UserRepository userRepository) {
        this.userRepository = userRepository;
    }

    @Override
    public void lock(UUID userId) {
        userRepository.lockForLedgerCreate(userId);
    }
}
