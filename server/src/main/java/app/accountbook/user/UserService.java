package app.accountbook.user;

import app.accountbook.common.DuplicateEmailException;
import app.accountbook.common.FieldErrorCode;
import app.accountbook.common.InvalidRequestException;
import app.accountbook.common.InvalidStateException;
import app.accountbook.common.Names;
import app.accountbook.common.NotFoundException;
import app.accountbook.common.NotLedgerMemberException;
import app.accountbook.common.deletionlog.DeletionKind;
import app.accountbook.common.deletionlog.DeletionLog;
import app.accountbook.ledger.Ledger;
import app.accountbook.ledger.LedgerMember;
import app.accountbook.ledger.LedgerRole;
import app.accountbook.ledger.LedgerService;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.stream.Collectors;
import org.hibernate.exception.ConstraintViolationException;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class UserService {

    /** V1의 이름 없는 UNIQUE (email)에 PostgreSQL이 붙인 제약 이름. */
    private static final String EMAIL_UNIQUE_CONSTRAINT = "users_email_key";

    private static final String DISPLAY_NAME_FIELD = "displayName";
    private static final String LOGIN_FAILED = "로그인 실패: {}";
    private static final String UNKNOWN_ACCOUNT = "알 수 없는 계정";
    private static final String CHANGE_FAILED = "비밀번호 바꾸기 실패: 사용자 {}, {}";
    private static final String CURRENT_PASSWORD = "currentPassword";
    private static final String WITHDRAWAL_FAILED = "탈퇴 신청 실패: 사용자 {}, {}";
    private static final String PASSWORD = "password";
    /** 마지막 취소 가능일을 정하는 날짜의 시간대와 유예 기간(P-110). */
    private static final ZoneId WITHDRAWAL_ZONE = ZoneId.of("Asia/Seoul");
    private static final int WITHDRAWAL_GRACE_DAYS = 30;

    private static final Logger log = LoggerFactory.getLogger(UserService.class);

    private final UserRepository userRepository;
    private final LedgerService ledgerService;
    private final PasswordHasher passwordHasher;
    private final TransactionTemplate transactionTemplate;
    private final SignupAllowlist allowlist;
    private final UserConsents consents;
    private final Clock clock;
    private final DeletionLog deletionLog;
    /** 비교할 저장값이 없을 때 대신 비교하는 값. 저장하는 값과 같은 방식으로 만들고, 맞다고 나와도 쓰지 않는다. */
    private final String decoyHash;

    UserService(UserRepository userRepository, LedgerService ledgerService, PasswordHasher passwordHasher,
                TransactionTemplate transactionTemplate, SignupAllowlist allowlist, UserConsents consents, Clock clock,
                DeletionLog deletionLog) {
        this.userRepository = userRepository;
        this.ledgerService = ledgerService;
        this.passwordHasher = passwordHasher;
        this.transactionTemplate = transactionTemplate;
        this.allowlist = allowlist;
        this.consents = consents;
        this.clock = clock;
        this.deletionLog = deletionLog;
        this.decoyHash = passwordHasher.hash("decoy1" + UUID.randomUUID());
    }

    /**
     * 사용자와 개인 장부({@code 내 가계부}, Asia/Seoul), OWNER 구성원,
     * 기본 카테고리(P-223: 지출 11개, 수입 4개, 지출과 수입의 {@code 미분류}. {@link LedgerService#create}), 이용약관과 개인정보 처리방침의 동의 기록
     * (P-112, #504)을 한 트랜잭션으로 만든다. 동의 일시는 사용자의 created_at과 같은 트랜잭션 시각이다.
     * 중간에 실패하면 아무것도 남지 않는다(F-002).
     * 이메일은 맞춘 값({@link EmailNormalizer})으로 저장하고 중복을 검사한다(P-101).
     * 같은 이메일로 동시에 가입하면 한 건만 성공하고 나머지는 {@link DuplicateEmailException}이다.
     * 표시 이름은 P-214의 글자 규칙({@link Names})으로 맞춘 1~{@value User#DISPLAY_NAME_MAX_LENGTH}자다(P-101).
     * 비밀번호는 NFKC로 맞춘 값으로 규칙({@link PasswordPolicy})을 보고 Argon2id 해시로만 저장한다.
     * 두 문서에 모두 동의하고 지금 버전({@link ConsentProperties})에 동의했어야 한다. 동의 오류도 형식 오류와 함께 알린다.
     * 형식 오류는 모두 모아 알리고(#29), 형식이 모두 맞을 때만 허용 목록({@link SignupAllowlist}, P-102)과 중복을 차례로 본다.
     * 중복인 이메일의 계정이 탈퇴 유예 중이면 {@code email} WITHDRAWAL_PENDING이고 아니면 {@link DuplicateEmailException}이다
     * (P-110, #505).
     * 해시는 비싸므로 입력 검사와 중복 확인이 끝난 뒤에 한다(ADR 001 결정 7).
     * 해시와 그 자리를 기다리는 동안 DB 연결을 잡지 않도록 저장만 트랜잭션으로 한다. 이 메서드를 트랜잭션 안에서 부르지 않는다.
     */
    public User createUser(String rawEmail, String rawPassword, String rawDisplayName, SignupConsent consent) {
        List<InvalidRequestException> errors = new ArrayList<>();
        String email = checked(errors, () -> EmailNormalizer.normalize(rawEmail));
        // 해시할 때도 같은 규칙을 본다. 여기서는 DB 조회와 해시보다 먼저 떨어뜨리려고 부른다.
        checked(errors, () -> PasswordPolicy.normalizeAndValidate(rawPassword));
        String displayName = checked(errors, () -> normalizeDisplayName(rawDisplayName));
        consents.check(consent, errors);
        if (!errors.isEmpty()) {
            throw InvalidRequestException.ofAll(errors);
        }
        if (!allowlist.allows(email)) {
            throw new InvalidRequestException("email", FieldErrorCode.NOT_ALLOWED, "가입이 허용된 이메일이 아닙니다.");
        }
        Optional<Boolean> withdrawalPending = userRepository.findWithdrawalPendingByEmail(email);
        if (withdrawalPending.orElse(false)) {
            throw new InvalidRequestException("email", FieldErrorCode.WITHDRAWAL_PENDING, "탈퇴 처리 중인 이메일입니다.");
        }
        if (withdrawalPending.isPresent()) {
            throw new DuplicateEmailException();
        }
        String passwordHash = passwordHasher.hash(rawPassword);
        User user = transactionTemplate.execute(status ->
                saveWithPersonalLedger(User.of(email, passwordHash, displayName)));
        log.info("가입: 사용자 {}", user.getId());
        return user;
    }

    /**
     * 로그인의 확인(F-009). 이메일과 비밀번호가 맞으면 사용자 id와 확인할 때 본 저장값({@link LoginCheck#passed})이고, 아니면
     * 그 이유({@link LoginCheck#failure})다. 이유는 보안 감사 기록(#567)에만 쓰고 응답에서는 나누지 않는다(P-105).
     * 이메일은 가입과 같은 방식({@link EmailNormalizer})으로, 비밀번호는 NFKC로 맞춰 비교한다.
     * 걸린 시간으로 가입 여부가 드러나지 않게, 맞는 사용자가 없거나 저장값이 비교할 수 없는 모양이어도 가짜 저장값과 비교한다(ADR 001 결정 7).
     * 비교할 수 없는 비밀번호({@link PasswordPolicy#isComparable})는 비교하지 않으므로, 가려 줄 비교가 없는 조회도 하지 않는다.
     * 비교와 그 자리를 기다리는 동안 DB 연결을 잡지 않도록 이 메서드를 트랜잭션 안에서 부르지 않는다.
     * 자리가 나지 않으면 {@link PasswordHashBusyException}이다.
     *
     * <p>실패는 사용자 id로 남긴다. 찾은 사용자가 없으면 알 수 없는 계정이고 입력한 값은 남기지 않는다(ADR 001 결정 10).
     *
     * <p>로그인은 계열을 만드는 트랜잭션에서 받은 결과를 {@link #lockForLogin}에 돌려준다(ADR 001 결정 7).
     */
    public LoginCheck checkLogin(String rawEmail, String rawPassword) {
        if (!PasswordPolicy.isComparable(rawPassword)) {
            log.info(LOGIN_FAILED, UNKNOWN_ACCOUNT);
            return new LoginCheck(null, LoginCheck.Failure.PASSWORD_NOT_COMPARABLE);
        }
        Optional<User> found = findByEmail(rawEmail);
        Optional<User> comparable = found.filter(user -> StoredPasswordHash.isComparable(user.getPasswordHash()));
        boolean matches = passwordHasher.matches(rawPassword,
                comparable.map(User::getPasswordHash).orElse(decoyHash));
        Optional<PasswordCheck> check = comparable.filter(user -> matches)
                .map(user -> new PasswordCheck(user.getId(), user.getPasswordHash()));
        if (check.isPresent()) {
            return new LoginCheck(check.get(), null);
        }
        log.info(LOGIN_FAILED, found.map(user -> "사용자 " + user.getId()).orElse(UNKNOWN_ACCOUNT));
        return new LoginCheck(null,
                found.isPresent() ? LoginCheck.Failure.WRONG_PASSWORD : LoginCheck.Failure.NO_ACCOUNT);
    }

    /**
     * 로그인이 계열을 만드는 트랜잭션 안에서 부른다. 사용자 행을 {@code FOR NO KEY UPDATE}로 잠그고 확인할 때 본 저장값이
     * 그대로인지 본다(dba와 정함, #26, #505). 그대로이면 잠근 뒤의 값으로 탈퇴 유예를 보고, 유예 중이면 취소한다(F-009, F-019).
     * 잠그기 전에 읽은 유예 여부로 판단하지 않으므로, 확인과 잠금 사이에 접수된 탈퇴도 취소하고 그사이 다른 쪽이 취소했으면
     * 취소했다고 답하지 않는다. 유예는 날짜가 아니라 남아 있는 탈퇴 상태로 본다. 마지막 취소 가능일이 지났어도 영구 삭제가
     * 아직 지우지 않았으면 취소한다. 잠금은 그 트랜잭션이 끝날 때까지 남아 비밀번호 바꾸기, 탈퇴 신청, 다른 로그인과 서로
     * 기다린다. 확인한 뒤 비밀번호가 바뀌었거나 사용자가 지워졌으면 {@link LoginLock#PASSWORD_CHANGED}이고 아무것도 바꾸지 않는다.
     * 취소하면 커밋 뒤 삭제 기록에 사용자 id와 시각만 쓴다(#140).
     */
    public LoginLock lockForLogin(PasswordCheck check) {
        UUID userId = check.userId();
        if (userRepository.lockPasswordHashForChange(userId).filter(check.storedHash()::equals).isEmpty()) {
            log.info(LOGIN_FAILED, "사용자 " + userId + ", 확인한 뒤 비밀번호가 바뀜");
            return LoginLock.PASSWORD_CHANGED;
        }
        if (userRepository.cancelWithdrawal(userId) == 0) {
            return LoginLock.ACTIVE;
        }
        deletionLog.record(DeletionKind.WITHDRAWAL_CANCEL, userId, clock.instant().truncatedTo(ChronoUnit.MICROS));
        log.info("탈퇴 취소: 사용자 {}", userId);
        return LoginLock.WITHDRAWAL_CANCELLED;
    }

    /**
     * 비밀번호 바꾸기의 확인(#31, F-015). 빠진 현재 비밀번호(REQUIRED)와 새 비밀번호의 규칙({@link PasswordPolicy}) 오류를 모아
     * 알리고, 형식이 맞을 때만 현재 비밀번호를 로그인처럼 NFKC로 맞춰 비교한다. 틀리거나 비교할 수 없는 입력(512자 초과 등)이면
     * {@code currentPassword} INCORRECT다. 맞으면 새 해시를 확인할 때 본 저장값과 함께 준다. 트랜잭션 안에서 부르지 않는다.
     */
    public PasswordChange checkPasswordChange(UUID actorId, String rawCurrentPassword, String rawNewPassword) {
        List<InvalidRequestException> errors = new ArrayList<>();
        if (rawCurrentPassword == null || rawCurrentPassword.isEmpty()) {
            errors.add(new InvalidRequestException(CURRENT_PASSWORD, FieldErrorCode.REQUIRED, "현재 비밀번호가 있어야 합니다."));
        }
        try {
            PasswordPolicy.normalizeAndValidate(rawNewPassword);
        } catch (InvalidRequestException e) {
            errors.add(new InvalidRequestException("newPassword", e.code(), e.getMessage()));
        }
        if (!errors.isEmpty()) {
            throw InvalidRequestException.ofAll(errors);
        }
        String stored = userRepository.findById(actorId).map(User::getPasswordHash).orElseThrow(NotFoundException::new);
        if (!PasswordPolicy.isComparable(rawCurrentPassword) || !passwordHasher.matches(rawCurrentPassword, stored)) {
            log.info(CHANGE_FAILED, actorId, "현재 비밀번호가 틀림");
            throw incorrectCurrentPassword();
        }
        return new PasswordChange(actorId, stored, passwordHasher.hash(rawNewPassword));
    }

    /**
     * 비밀번호 바꾸기의 저장. auth가 다른 계열의 폐기와 함께 연 트랜잭션 안에서 부른다(ADR 001 결정 7). 사용자 행을
     * {@code FOR NO KEY UPDATE}로 잠가 로그인의 {@code FOR SHARE}와 서로 기다리고, 확인할 때 본 저장값이 그대로일 때만 바꾼다.
     * 확인한 뒤 비밀번호가 바뀌었거나 사용자가 지워졌으면 아무것도 바꾸지 않고 {@code currentPassword} INCORRECT다.
     */
    public void changePassword(PasswordChange change) {
        boolean unchanged = userRepository.lockPasswordHashForChange(change.userId())
                .filter(change.storedHash()::equals).isPresent();
        if (!unchanged) {
            log.info(CHANGE_FAILED, change.userId(), "확인한 뒤 비밀번호가 바뀜");
            throw incorrectCurrentPassword();
        }
        userRepository.updatePasswordHash(change.userId(), change.newHash());
        log.info("비밀번호 바꿈: 사용자 {}", change.userId());
    }

    /**
     * 비밀번호 재설정(#507, F-013)의 새 비밀번호를 규칙({@link PasswordPolicy})으로 본다. 틀리면 {@code newPassword}의 입력
     * 오류(REQUIRED, TOO_LONG, INVALID_FORMAT)이고 문구에 입력값을 넣지 않는다. 해시하지 않는다.
     */
    public void checkNewPassword(String rawNewPassword) {
        try {
            PasswordPolicy.normalizeAndValidate(rawNewPassword);
        } catch (InvalidRequestException e) {
            throw new InvalidRequestException("newPassword", e.code(), e.getMessage());
        }
    }

    /**
     * 비밀번호 재설정(#507)의 새 해시를 만든다. 규칙은 {@link #checkNewPassword}와 같다. 해시는 오래 걸리므로 트랜잭션 안에서
     * 부르지 않는다. 자리가 나지 않거나 기다리는 요청이 이미 많으면 {@link PasswordHashBusyException}.
     */
    public PasswordReset hashNewPassword(String rawNewPassword) {
        checkNewPassword(rawNewPassword);
        return new PasswordReset(passwordHasher.hash(rawNewPassword));
    }

    /**
     * 비밀번호 재설정(#507): 사용자 행을 {@code FOR NO KEY UPDATE}로 잠근다. 사용자가 없으면 false다. auth가 재설정 토큰을 쓰는
     * 트랜잭션에서 토큰보다 먼저 부른다. 재설정 요청(#503)도 사용자 행을 먼저 잠그고 토큰을 지우므로 둘이 서로 기다리지 않는다.
     * 탈퇴 유예 중인 사용자도 잠근다(유예 중에도 재설정할 수 있다).
     */
    public boolean lockForPasswordReset(UUID userId) {
        return userRepository.lockPasswordHashForChange(userId).isPresent();
    }

    /**
     * 비밀번호 재설정(#507)의 저장. {@link #lockForPasswordReset}으로 잠근 그 트랜잭션 안에서 부른다. 비밀번호 해시만 바꾸고
     * 탈퇴 신청은 그대로 둔다(재설정만으로 탈퇴가 취소되지 않는다).
     */
    public void resetPassword(UUID userId, PasswordReset reset) {
        userRepository.updatePasswordHash(userId, reset.newHash());
    }

    /** 문구에 입력값을 넣지 않는다. */
    private static InvalidRequestException incorrectCurrentPassword() {
        return new InvalidRequestException(CURRENT_PASSWORD, FieldErrorCode.INCORRECT, "현재 비밀번호가 맞지 않습니다.");
    }

    /**
     * 비밀번호 재설정 요청(#503, F-012)의 받는 사람. 이메일은 가입·로그인과 같이 맞춘다(P-101). 비었으면 REQUIRED,
     * 형식이 틀리면 INVALID_FORMAT(254자를 넘으면 TOO_LONG)인 입력 오류이고 문구에 입력값을 넣지 않는다. 가입된 이메일이면
     * 그 사용자 행을 {@code FOR NO KEY UPDATE}로 잠그고 id와 맞춘 이메일을 준다. 가입되지 않았으면 비어 있다. auth가 재설정
     * 토큰을 만드는 트랜잭션 안에서 부른다. 잠금은 그 트랜잭션이 끝날 때까지 남아 같은 사용자의 요청을 차례로 세운다.
     * 로그는 남기지 않는다(부르는 쪽이 사용자 id만 남긴다).
     */
    public Optional<PasswordResetRecipient> lockPasswordResetRecipient(String rawEmail) {
        String email = EmailNormalizer.normalize(rawEmail);
        return userRepository.lockIdByEmail(email).map(id -> new PasswordResetRecipient(id, email));
    }

    /**
     * 이 id의 사용자가 있고 탈퇴 유예 중이 아닌가. 토큰의 사용자가 탈퇴를 신청했거나 지워졌는지 요청마다 본다(ADR 001 결정 1,
     * #502). 사용자의 값은 내주지 않는다.
     */
    public boolean isActive(UUID userId) {
        return userRepository.isActive(userId);
    }

    /**
     * 탈퇴 사전 검사(#502, F-018, M-05). 호출자가 속한 장부를 다른 구성원이 있는 내 장부(있으면 탈퇴할 수 없다)와 나만 있는
     * 장부(영구 삭제 때 함께 지워진다)로 나누고, 지금 신청하면 받을 마지막 취소 가능일을 준다. 다른 사용자를 고를 인자는 없다.
     */
    public WithdrawalPreview withdrawalPreview(UUID actorId) {
        List<WithdrawalLedger> ledgers = userRepository.findLedgersForWithdrawal(actorId);
        return new WithdrawalPreview(ledgers.stream().filter(WithdrawalLedger::blocks).toList(),
                ledgers.stream().filter(WithdrawalLedger::solo).toList(), lastDayOf(clock.instant()));
    }

    /**
     * 탈퇴 신청의 확인(#502, F-018). 비밀번호가 없으면 {@code password} REQUIRED, 다른 구성원이 있는 내 장부가 있으면
     * {@link InvalidStateException}이고, 그다음에 비밀번호를 로그인처럼 NFKC로 맞춰 비교한다. 틀리거나 비교할 수 없는
     * 입력(512자 초과 등)이면 {@code password} INCORRECT다. 맞으면 확인할 때 본 저장값과 함께 준다. 트랜잭션 안에서 부르지 않는다.
     */
    public PasswordCheck checkWithdrawal(UUID actorId, String rawPassword) {
        if (rawPassword == null || rawPassword.isEmpty()) {
            throw new InvalidRequestException(PASSWORD, FieldErrorCode.REQUIRED, "비밀번호가 있어야 합니다.");
        }
        requireNoBlockingLedger(actorId);
        String stored = userRepository.findById(actorId).map(User::getPasswordHash).orElseThrow(NotFoundException::new);
        if (!PasswordPolicy.isComparable(rawPassword) || !passwordHasher.matches(rawPassword, stored)) {
            log.info(WITHDRAWAL_FAILED, actorId, "비밀번호가 틀림");
            throw incorrectPassword();
        }
        return new PasswordCheck(actorId, stored);
    }

    /**
     * 탈퇴 신청의 기록. auth가 모든 계열의 폐기와 함께 연 트랜잭션 안에서 부른다(ADR 004). 사용자 행을 {@code FOR NO KEY UPDATE}로
     * 잠그고 확인할 때 본 저장값이 그대로일 때만 기록한다. 그 사이에 비밀번호가 바뀌었거나 사용자가 지워졌으면 {@code password}
     * INCORRECT, 다른 구성원이 있는 내 장부가 생겼거나 이미 유예 중이면 {@link InvalidStateException}이다. 접수 시각과
     * 마지막 취소 가능일을 적고 마지막 취소 가능일을 준다. 장부와 구성원 자격은 그대로 둔다(P-110). 커밋 뒤 삭제 기록에 사용자
     * id와 접수 시각만 쓴다(#140).
     */
    public LocalDate recordWithdrawal(PasswordCheck check) {
        UUID userId = check.userId();
        if (userRepository.lockPasswordHashForChange(userId).filter(check.storedHash()::equals).isEmpty()) {
            log.info(WITHDRAWAL_FAILED, userId, "확인한 뒤 비밀번호가 바뀜");
            throw incorrectPassword();
        }
        requireNoBlockingLedger(userId);
        Instant requestedAt = clock.instant().truncatedTo(ChronoUnit.MICROS);
        LocalDate lastDay = lastDayOf(requestedAt);
        if (userRepository.requestWithdrawal(userId, requestedAt, lastDay) == 0) {
            log.info(WITHDRAWAL_FAILED, userId, "이미 신청함");
            throw new InvalidStateException("이미 탈퇴를 신청했습니다.");
        }
        deletionLog.record(DeletionKind.WITHDRAWAL_REQUEST, userId, requestedAt);
        log.info("탈퇴 신청: 사용자 {}, 마지막 취소 가능일 {}", userId, lastDay);
        return lastDay;
    }

    /** 문구에 입력값을 넣지 않는다. */
    private static InvalidRequestException incorrectPassword() {
        return new InvalidRequestException(PASSWORD, FieldErrorCode.INCORRECT, "비밀번호가 맞지 않습니다.");
    }

    private void requireNoBlockingLedger(UUID userId) {
        if (userRepository.findLedgersForWithdrawal(userId).stream().anyMatch(WithdrawalLedger::blocks)) {
            log.info(WITHDRAWAL_FAILED, userId, "다른 구성원이 있는 내 장부가 있음");
            throw new InvalidStateException("다른 구성원이 있는 내 장부가 있어 탈퇴할 수 없습니다.");
        }
    }

    /** 마지막 취소 가능일: 접수한 서울 날짜 + 30일(P-110). */
    static LocalDate lastDayOf(Instant requestedAt) {
        return LocalDate.ofInstant(requestedAt, WITHDRAWAL_ZONE).plusDays(WITHDRAWAL_GRACE_DAYS);
    }

    /**
     * 호출자 자신의 이메일과 표시 이름(#30, F-014). 다른 사용자의 값을 고를 인자는 없다.
     * 토큰을 확인한 뒤 그 사이에 사용자가 지워졌으면 {@link NotFoundException}이다.
     */
    public UserProfile profile(UUID actorId) {
        return userRepository.findById(actorId).map(UserProfile::of).orElseThrow(NotFoundException::new);
    }

    /**
     * 호출자 자신의 표시 이름을 바꾸고 바뀐 값을 준다(#68, F-014). 다른 사용자를 고를 인자는 없고 이메일은 바꾸지 않는다(P-113).
     * 규칙은 가입과 같다(P-101, {@link #normalizeDisplayName}). 같은 이름이어도 성공이다. 나중 저장이 덮어쓴다.
     * 표시 이름 칸만 고쳐, 그 사이에 바뀐 비밀번호 해시를 되돌리지 않는다. 토큰을 확인한 뒤 사용자가 지워졌으면
     * {@link NotFoundException}이다. 거래 응답의 사람 이름은 사본이 아니라 응답 때 읽는 값({@link #memberDisplayNames})이라
     * 내가 속한 모든 장부에 바로 새 이름이 나온다.
     */
    public UserProfile changeDisplayName(UUID actorId, String rawDisplayName) {
        String displayName = normalizeDisplayName(rawDisplayName);
        UserProfile profile = transactionTemplate.execute(status -> {
            if (userRepository.updateDisplayName(actorId, displayName) == 0) {
                throw new NotFoundException();
            }
            return profile(actorId);
        });
        log.info("표시 이름 바꿈: 사용자 {}", actorId);
        return profile;
    }

    /** 가입과 표시 이름 바꾸기가 같은 규칙을 쓴다(P-101): P-214의 이름 규칙으로 맞춘 1~20자. */
    private static String normalizeDisplayName(String raw) {
        return Names.normalize(raw, User.DISPLAY_NAME_MAX_LENGTH, DISPLAY_NAME_FIELD);
    }

    /** 규칙에 맞으면 맞춘 값, 아니면 오류를 모으고 null. */
    private static String checked(List<InvalidRequestException> errors, Supplier<String> rule) {
        try {
            return rule.get();
        } catch (InvalidRequestException e) {
            errors.add(e);
            return null;
        }
    }

    /**
     * 장부의 지금 구성원과 지난 구성원(나간 사람, 내보내진 사람)의 표시 이름(사용자 id → 이름). 거래 응답의 사람 값(createdBy,
     * paidBy, updatedBy)과 변경 이력의 actor에 이름을 붙인다(ADR 002 2절, #14, #696). 한 번에 읽어 거래 수와 무관하다.
     * 지난 구성원은 그 장부의 기록에 있는 사람만이다. 탈퇴가 확정된 사람은 기록과 사용자 행이 지워져 이름이 없다.
     * 호출자가 지금 구성원이 아니면(지난 구성원이어도, 장부가 없어도) {@link NotLedgerMemberException}이다. 구성원 확인은 이름을
     * 읽은 문장으로 한다(호출당 SQL 수, #331).
     */
    public Map<UUID, String> memberDisplayNames(UUID actorId, UUID ledgerId) {
        List<UserRepository.LedgerPersonName> people = userRepository.findPersonNamesOf(ledgerId);
        if (people.stream().noneMatch(person -> person.getMember() && person.getId().equals(actorId))) {
            throw new NotLedgerMemberException();
        }
        return people.stream().collect(Collectors.toUnmodifiableMap(UserRepository.LedgerPersonName::getId,
                UserRepository.LedgerPersonName::getDisplayName, (same, again) -> same));
    }

    /**
     * 장부 구성원 목록(계약 3절 {@code GET /members}, #613, F-809). 모든 구성원이 본다. 소유자가 맨 위, 나머지는 들어온
     * 순서이고 탈퇴 유예 중인 구성원도 같이 나온다. 이메일은 내가 소유자일 때만 있다. 구성원이 아니면(장부가 없어도)
     * {@link NotLedgerMemberException}이다. 구성원 수와 무관하게 조회 한 번이다.
     */
    public List<LedgerMemberProfile> members(UUID actorId, UUID ledgerId) {
        List<LedgerMemberProfile> members = userRepository.findMemberProfiles(actorId, ledgerId);
        if (members.isEmpty()) {
            throw new NotLedgerMemberException();
        }
        return members;
    }

    /**
     * 구성원 권한 바꾸기(계약 3절 {@code PUT /members/{userId}/role}, #613, F-810). 판정과 잠금은
     * {@link LedgerService#changeRole}이 하고, 같은 트랜잭션에서 바뀐 구성원을 응답 모양으로 읽는다. 소유자만 바꿀 수 있으니
     * 이메일이 있다.
     */
    public LedgerMemberProfile changeMemberRole(UUID actorId, UUID ledgerId, UUID userId, @Nullable LedgerRole role) {
        LedgerMemberProfile changed = transactionTemplate.execute(status -> {
            LedgerMember member = ledgerService.changeRole(actorId, ledgerId, userId, role);
            User user = userRepository.findById(member.getUserId()).orElseThrow(NotFoundException::new);
            return new LedgerMemberProfile(user.getId(), user.getDisplayName(), member.getRole(), user.getEmail(),
                    member.getCreatedAt());
        });
        log.info("구성원 권한 바꿈: 장부 {}, 사용자 {}, {}", ledgerId, userId, role);
        return changed;
    }

    /** 형식이 틀린 이메일로 가입한 사람은 없다. */
    private Optional<User> findByEmail(String rawEmail) {
        String email;
        try {
            email = EmailNormalizer.normalize(rawEmail);
        } catch (InvalidRequestException e) {
            return Optional.empty();
        }
        return userRepository.findByEmail(email);
    }

    private User saveWithPersonalLedger(User newUser) {
        User user = saveUnlessDuplicate(newUser);
        consents.record(user.getId(), user.getCreatedAt());
        // 장부 만들기와 같은 길이다(ADR 009 결정 5): 장부, 소유자 행, 기본 카테고리와 미분류(LedgerContentSeed).
        ledgerService.create(user.getId(), Ledger.PERSONAL_LEDGER_NAME);
        return user;
    }

    /**
     * 바로 flush해서 DB 제약 위반을 이 메서드 안에서 받는다.
     * 중복 확인과 저장 사이(해시하는 동안)에 같은 이메일이 들어오면 나중 것이 유니크 제약에 걸리는데, 그것도 같은 이메일 오류로 알린다.
     */
    private User saveUnlessDuplicate(User user) {
        try {
            return userRepository.saveAndFlush(user);
        } catch (DataIntegrityViolationException e) {
            if (e.getCause() instanceof ConstraintViolationException violation
                    && EMAIL_UNIQUE_CONSTRAINT.equals(violation.getConstraintName())) {
                throw new DuplicateEmailException();
            }
            throw e;
        }
    }
}
