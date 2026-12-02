package app.accountbook.user;

import app.accountbook.ledger.InviterNames;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * 초대 보기(#617)의 초대한 사람 표시 이름({@link InviterNames}의 구현). 이름만 주고 이메일과 id는 주지 않는다. 쓸 수 있는
 * 초대로 판정한 뒤 그 초대를 만든 사람에게만 불린다.
 */
@Component
class UserInviterNames implements InviterNames {

    private final UserRepository userRepository;

    UserInviterNames(UserRepository userRepository) {
        this.userRepository = userRepository;
    }

    @Override
    public Optional<String> displayName(UUID userId) {
        return userRepository.findById(userId).map(User::getDisplayName);
    }
}
