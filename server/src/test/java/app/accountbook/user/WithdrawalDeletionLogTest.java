package app.accountbook.user;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import app.accountbook.common.InvalidRequestException;
import app.accountbook.common.InvalidStateException;
import app.accountbook.common.deletionlog.DeletionKind;
import app.accountbook.common.deletionlog.DeletionRecord;
import app.accountbook.common.deletionlog.TestDeletionLog;
import app.accountbook.support.Fixtures;
import app.accountbook.support.IntegrationTest;
import java.sql.Timestamp;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 탈퇴 신청과 취소의 삭제 기록(#140). 다시 적용할 때 같은 사람의 신청과 취소는 기록의 시각 순으로 마지막 것이 이기고, 30일
 * 유예는 기록의 신청 시각부터 센다. 그래서 신청은 DB의 접수 시각과 같은 값을, 취소는 그 뒤의 시각을 쓴다. 테스트 트랜잭션은
 * 롤백되므로 커밋되면 쓸 기록을 본다. 커밋 뒤에 쓰는 것은 DeletionLogTest가 본다.
 */
@IntegrationTest
class WithdrawalDeletionLogTest {

    static final String PASSWORD = "password1";

    @Autowired UserService userService;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;

    @Test
    void 탈퇴를_신청하면_사용자_id와_DB의_접수_시각을_기록한다() {
        User user = fixtures.user("withdraw@example.com");

        userService.recordWithdrawal(userService.checkWithdrawal(user.getId(), PASSWORD));

        Timestamp requestedAt = jdbc.queryForObject("select withdrawal_requested_at from users where id = ?",
                Timestamp.class, user.getId());
        assertThat(TestDeletionLog.pending()).containsExactly(
                new DeletionRecord(DeletionKind.WITHDRAWAL_REQUEST, user.getId(), requestedAt.toInstant()));
    }

    @Test
    void 이미_신청했거나_확인한_뒤_비밀번호가_바뀌었으면_기록하지_않는다() {
        User user = fixtures.user("withdraw@example.com");
        PasswordCheck check = userService.checkWithdrawal(user.getId(), PASSWORD);
        userService.recordWithdrawal(check);
        User other = fixtures.user("other@example.com");

        assertThatThrownBy(() -> userService.recordWithdrawal(check)).isInstanceOf(InvalidStateException.class);
        assertThatThrownBy(() -> userService.recordWithdrawal(new PasswordCheck(other.getId(), "changed")))
                .isInstanceOf(InvalidRequestException.class);

        assertThat(TestDeletionLog.pending()).extracting(DeletionRecord::kind, DeletionRecord::targetId)
                .containsExactly(tuple(DeletionKind.WITHDRAWAL_REQUEST, user.getId()));
    }

    /** 취소 기록이 없으면 복원 뒤 다시 적용할 때 취소한 계정을 지운다. 취소는 신청보다 늦은 시각이다. */
    @Test
    void 유예_중에_로그인하면_취소하고_사용자_id와_취소_시각을_기록한다() {
        User user = fixtures.user("withdraw@example.com");
        userService.recordWithdrawal(userService.checkWithdrawal(user.getId(), PASSWORD));

        LoginLock lock = userService.lockForLogin(userService.checkLogin(user.getEmail(), PASSWORD).passed());

        assertThat(lock).isEqualTo(LoginLock.WITHDRAWAL_CANCELLED);
        List<DeletionRecord> pending = TestDeletionLog.pending();
        assertThat(pending).extracting(DeletionRecord::kind, DeletionRecord::targetId).containsExactly(
                tuple(DeletionKind.WITHDRAWAL_REQUEST, user.getId()), tuple(DeletionKind.WITHDRAWAL_CANCEL, user.getId()));
        assertThat(pending.get(1).at()).isAfterOrEqualTo(pending.get(0).at());
    }

    @Test
    void 유예_중이_아니면_로그인해도_기록하지_않는다() {
        User user = fixtures.user("active@example.com");

        LoginLock lock = userService.lockForLogin(userService.checkLogin(user.getEmail(), PASSWORD).passed());

        assertThat(lock).isEqualTo(LoginLock.ACTIVE);
        assertThat(TestDeletionLog.pending()).isEmpty();
    }
}
