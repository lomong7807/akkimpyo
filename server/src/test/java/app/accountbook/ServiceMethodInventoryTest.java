package app.accountbook;

import static org.assertj.core.api.Assertions.assertThat;

import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.lang.reflect.Parameter;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.Configuration;
import org.springframework.stereotype.Component;
import org.springframework.stereotype.Controller;

/**
 * 서비스와 조회 클래스의 공개 메서드 목록을 리플렉션으로 읽어, 호출자(actorId)를 받지 않는 공개 메서드가
 * 허용 목록 밖에 생기지 않게 한다(이슈 #19, PR #134의 security 권고 1).
 *
 * <p>호출자를 받는 메서드가 {@link CrossLedgerAccessTest}의 표에 빠짐없이 있는지는 그 테스트의 마지막 줄이
 * {@link #actorMethodNames()}와 대조한다.
 *
 * <p>대상은 손으로 나열하지 않는다. main 코드의 {@code app.accountbook} 아래에서 스프링 빈이 되는 클래스
 * ({@code @Component}와 그것을 품은 {@code @Service} 등)를 모두 찾고, 설정({@code @Configuration})과
 * 컨트롤러({@code @Controller})만 뺀다. 메서드는 시그니처가 아니라 "클래스.메서드" 이름으로 다룬다.
 * 스프링 컨텍스트와 DB는 쓰지 않는다.
 */
class ServiceMethodInventoryTest {

    static final String ROOT = "app.accountbook";

    /**
     * 호출자를 받지 않아도 되는 공개 메서드와 그 이유. 여기 있는 메서드는 권한을 확인하지 않으므로
     * 컨트롤러가 요청에서 받은 id를 그대로 넘겨 부르면 안 된다. 줄을 더할 때는 security 검토를 받는다.
     * {@code Map.of}가 10쌍까지라 나눠 합친다.
     */
    static final Map<String, String> NO_ACTOR_ALLOWED = Stream.of(Map.of(
            "UserService.checkLogin",
            "로그인에서 호출자를 알아내는 확인 자체다(ADR 001 결정 7). 사용자 id를 받지 않고, 이메일과 비밀번호가 맞을 때만 그 "
                    + "사용자의 id와 확인할 때 본 저장값을 user 밖에서 꺼낼 수 없는 채로 준다. 아니면 보안 감사 기록(#567)에 쓸 "
                    + "실패의 이유만 준다",
            "UserService.lockForLogin",
            "로그인이 계열을 만드는 트랜잭션에서 checkLogin이 준 결과를 돌려주는 것뿐이다. 사용자 행을 잠그고, 그 사용자의 "
                    + "탈퇴 유예만 취소하며(#505) 결과의 종류만 답한다",
            "UserService.changePassword",
            "비밀번호 바꾸기(#31)의 저장. 호출자의 checkPasswordChange가 준 결과(그 사용자, 확인한 저장값, 새 해시)를 auth의 "
                    + "트랜잭션에서 돌려주는 것뿐이다. 다른 사용자를 고를 인자가 없다",
            "UserService.recordWithdrawal",
            "탈퇴 신청(#502)의 기록. 호출자의 checkWithdrawal이 준 결과(그 사용자, 확인한 저장값)를 auth의 트랜잭션에서 "
                    + "돌려주는 것뿐이다. 다른 사용자를 고를 인자가 없다",
            "LoginService.refresh",
            "갱신. 아직 호출자가 없다. 사용자 id를 받지 않고, refresh 쿠키가 쓸 수 있는 값일 때만 그 계열의 사용자 토큰을 준다",
            "LoginService.logout",
            "로그아웃(#28). 호출자가 없다(access token을 보지 않는다). 사용자 id를 받지 않고, 받은 refresh 쿠키 값마다 그 값이 "
                    + "가리키는 계열만 폐기하며(#320) 아무것도 돌려주지 않는다",
            "TransactionCategoryUsage.moveLines",
            "카테고리 삭제용 포트(CategoryUsage) 구현(#3). CategoryService가 구성원, 장부의 카테고리, 옮길 곳을 확인하고 잠근 "
                    + "뒤에 부른다",
            "DemoSeed.run",
            "local 프로파일에서만 생겨 기동 때 스프링이 부르는 ApplicationRunner(#349). demo.seed가 있을 때만 활성 프로파일을 "
                    + "다시 보고 데모 계정만 넣거나 지운다. api는 demo 모듈을 참조할 수 없다(ModuleBoundaryTest)",
            "UserService.lockPasswordResetRecipient",
            "비밀번호 재설정 요청(#503)이 auth의 트랜잭션에서 부른다. 이메일만 받아 그 이메일로 가입한 한 사용자의 id와 맞춘 "
                    + "이메일을 주고 그 사용자 행을 잠근다. 다른 사용자를 고를 인자가 없다",
            "PasswordResetService.request",
            "비밀번호 재설정 요청(#503). 호출자가 없다(로그인 전이다). 이메일만 받아 아무것도 돌려주지 않고, 가입 여부와 무관하게 "
                    + "결과가 같으며, 메일은 가입된 그 주소로만 보낸다"),
            Map.of(
            "CategoryService.uncategorized",
            "TransactionService가 구성원 확인 뒤에 부르는 내부용 조회. 다른 패키지에서 불러 공개 범위를 좁힐 수 없다",
            "UserService.createUser",
            "가입. 아직 호출자가 없다",
            "UserService.isActive",
            "토큰의 사용자가 아직 있고 탈퇴 유예 중이 아닌지 요청마다 보는 조회(ADR 001 결정 1, #502). 호출자를 정하기 전이고 "
                    + "참거짓만 답한다",
            "LoginService.login",
            "로그인. 아직 호출자가 없다. 사용자 id를 받지 않고, 이메일과 비밀번호가 맞을 때만 그 사용자의 토큰을 준다",
            "LoginService.signup",
            "가입. 아직 호출자가 없다. 사용자 id를 받지 않고, user의 가입(입력 규칙, 허용 목록, 중복)을 지나 새로 만든 사용자의 "
                    + "토큰만 준다",
            "AccessTokenVerifier.verify",
            "access token에서 호출자를 알아내는 메서드 자체다. 사용자 id를 받지 않는다",
            "TransactionAccountUsage.isUsed",
            "계좌 삭제 제한용 포트(AccountUsage) 구현. AccountService가 구성원 확인 뒤에 부른다",
            "TransactionCategoryUsage.countTransactions",
            "카테고리 삭제용 포트(CategoryUsage) 구현. CategoryService가 구성원과 장부의 카테고리인지 확인한 뒤에 부른다",
            "RequiredDbSettings.postProcessAfterInitialization",
            "기동할 때 스프링이 부르는 BeanPostProcessor. DB 접속 변수가 있는지만 보고 장부 데이터를 다루지 않는다"),
            Map.of(
            "LedgerPurge.purge",
            "탈퇴 영구 삭제(#506)가 장부 한 개를 통째로 지운다. 호출자(WithdrawnUsers)가 같은 트랜잭션에서 사용자 행과 장부 "
                    + "행을 잠그고 그 사용자 혼자 쓰는 장부인지 확인한 뒤에 부른다",
            "TransactionLedgerPurge.purge",
            "장부 삭제용 포트(LedgerContentPurge) 구현(#506). LedgerPurge가 혼자 쓰는 장부를 확인한 뒤에 부른다",
            "AccountLedgerPurge.purge",
            "장부 삭제용 포트(LedgerContentPurge) 구현(#506). LedgerPurge가 혼자 쓰는 장부를 확인한 뒤에 부른다",
            "CategoryLedgerPurge.purge",
            "장부 삭제용 포트(LedgerContentPurge) 구현(#506). LedgerPurge가 혼자 쓰는 장부를 확인한 뒤에 부른다",
            "EventLedgerPurge.purge",
            "장부 삭제용 포트(LedgerContentPurge) 구현(#506, #611). LedgerPurge가 혼자 쓰는 장부를 확인한 뒤에 부른다",
            "CategoryLedgerSeed.seed",
            "장부 만들기용 포트(LedgerContentSeed) 구현(#610). LedgerService.create가 장부와 호출자의 소유자 행을 만든 같은 "
                    + "트랜잭션에서 그 새 장부에만 부른다. 기본 카테고리를 넣을 뿐 읽어 돌려주는 것이 없다",
            "WithdrawnUsers.due",
            "탈퇴 영구 삭제(#506) 예약 작업의 대상 조회. 날짜만 받고 마지막 취소 가능일이 지난 사용자 id만 준다",
            "WithdrawnUsers.lockDue",
            "탈퇴 영구 삭제(#506)가 계정마다 사용자 행을 잠그고 아직 유예가 지난 상태인지 다시 본다. 다른 구성원이 있는 장부의 "
                    + "소유자가 아닐 때만 user 밖에서 만들 수 없는 결과를 준다(#109)",
            "WithdrawnUsers.deleteLedgers",
            "탈퇴 영구 삭제(#506). lockDue가 준 결과(잠그고 확인한 사용자와 그 혼자 쓰는 장부)만 지운다. 다른 장부를 고를 인자가 "
                    + "없다",
            "WithdrawnUsers.delete",
            "탈퇴 영구 삭제(#506). lockDue가 준 결과의 사용자의 동의 기록, 지난 구성원 기록(#612)과 사용자 행만 지운다. 다른 "
                    + "사용자를 고를 인자가 없다"),
            Map.of(
            "UserService.checkNewPassword",
            "비밀번호 재설정(#507)의 새 비밀번호를 규칙으로만 본다. 사용자를 받지 않고 데이터를 읽지 않는다",
            "UserService.hashNewPassword",
            "비밀번호 재설정(#507)의 새 해시를 만든다. 사용자를 받지 않고 데이터를 읽지 않으며, 해시는 user 밖에서 꺼낼 수 없다",
            "UserService.lockForPasswordReset",
            "비밀번호 재설정(#507)이 auth의 트랜잭션에서 부른다. 사용자 id는 쓸 수 있는 재설정 토큰의 행에서 읽은 것이다. "
                    + "사용자 행을 잠그고 참거짓만 답한다",
            "UserService.resetPassword",
            "비밀번호 재설정(#507)의 저장. auth가 쓸 수 있는 재설정 토큰을 같은 트랜잭션에서 쓴 뒤 그 토큰의 사용자에게만 "
                    + "hashNewPassword가 준 해시를 저장한다",
            "PasswordResetConfirmService.check",
            "비밀번호 재설정 링크의 확인(#507). 호출자가 없다(로그인 전이다). 토큰만 받아 아무것도 돌려주지 않고, 쓸 수 없는 "
                    + "토큰은 이유와 무관하게 같은 예외다",
            "PasswordResetConfirmService.confirm",
            "비밀번호 재설정(#507). 호출자가 없다(로그인 전이다). 토큰과 새 비밀번호만 받아 그 토큰의 사용자만 바꾸고 아무것도 "
                    + "돌려주지 않는다",
            "SecurityAudit.originRejected",
            "보안 감사 기록(#567)의 출처 거부. 호출자가 없다(인증 경로의 필터다). 인자를 받지 않고 메모리의 지금 1분의 수만 "
                    + "하나 더하며(#598, 1분마다 한 줄로 저장) 아무것도 돌려주지 않는다",
            "ForwardedClientAddress.current",
            "보안 감사 기록(#567)의 클라이언트 IP. 지금 요청의 주소만 읽고 데이터를 읽거나 바꾸지 않는다",
            "DeletionLog.record",
            "삭제 기록(#140). 영구 삭제와 탈퇴 신청·취소·삭제를 한 서비스·작업이 그 트랜잭션 안에서 부른다. DB를 읽거나 바꾸지 "
                    + "않고 커밋된 뒤 서버 디스크의 파일에 한 줄만 더하며 아무것도 돌려주지 않는다"),
            Map.of(
            "WithdrawnUsers.leaveSharedLedgers",
            "탈퇴 정리(#109). lockDue가 준 결과(잠그고 확인한 사용자)를 가리키는 값만 비우고 그 사용자의 구성원 행만 지운다. "
                    + "다른 사용자를 고를 인자가 없다",
            "WithdrawnMembers.remove",
            "탈퇴 정리(#109). WithdrawnUsers.leaveSharedLedgers가 사용자 행을 잠그고 유예가 지났는지 확인한 뒤에만 부른다",
            "TransactionWithdrawnMemberTraces.clear",
            "탈퇴 정리용 포트(WithdrawnMemberTraces) 구현(#109). WithdrawnMembers가 구성원 행을 지우기 전에 부른다",
            "EventService.currentEvents",
            "거래 응답에 지금 소속된 이벤트를 붙이는 조회(#619, ADR 010 결정 3). api가 구성원 확인(memberDisplayNames) 뒤에 그 "
                    + "장부에서 읽은 거래의 id로 부른다. 장부 조건으로 그 장부의 거래만 보고 이벤트 id와 이름만 준다",
            "TransactionService.releaseEvent",
            "이벤트 지우기(#619)가 구성원을 확인하고 장부와 그 이벤트 행을 잠근 뒤 같은 트랜잭션에서 부른다. 그 장부에서 그 "
                    + "이벤트를 직접 넣은 거래만 자동으로 되돌리고 개수만 준다",
            "UserWithdrawalStanding.lockPending",
            "소유권 넘기기용 포트(WithdrawalStanding) 구현(#685). LedgerService.transferOwnership이 같은 트랜잭션에서 받는 "
                    + "사람의 사용자 행을 잠그고 탈퇴 유예 여부만 참거짓으로 받는다. 그 값은 소유자인지와 받는 사람이 이 장부의 "
                    + "편집 가능 구성원인지 확인한 뒤에만 판정에 쓴다. 잠금은 받는 사람의 소유 장부 수를 세기 전이다(#753)",
            "UserWithdrawalStanding.lockForExit",
            "나가기·내보내기용 포트(WithdrawalStanding) 구현(#751). LedgerService.leave·remove가 같은 트랜잭션에서 장부 행보다 "
                    + "먼저 나가거나 내보내지는 사람의 사용자 행을 FOR KEY SHARE로 잠그는 것뿐이다. 아무것도 읽어 돌려주거나 "
                    + "바꾸지 않는다",
            "UserLedgerCreatorLock.lock",
            "장부 만들기용 포트(LedgerCreatorLock) 구현(#664). LedgerService.createWithinLimit이 같은 트랜잭션에서 호출자 "
                    + "자신의 사용자 행을 잠그는 것뿐이다. 아무것도 읽어 돌려주거나 바꾸지 않는다"),
            replay("DeletionLogReplay.run", "WithdrawnUsers.exists", "WithdrawnUsers.replayRequest",
                    "WithdrawnUsers.replayCancel", "TransactionDeletionReplay.kinds", "TransactionDeletionReplay.holds",
                    "TransactionDeletionReplay.apply", "WithdrawalDeletionReplay.kinds",
                    "WithdrawalDeletionReplay.holds", "WithdrawalDeletionReplay.apply"))
            .flatMap(map -> map.entrySet().stream())
            .collect(Collectors.toUnmodifiableMap(Map.Entry::getKey, Map.Entry::getValue));

    private static Map<String, String> replay(String... names) {
        return Stream.of(names).collect(Collectors.toMap(name -> name, name -> "삭제 기록의 다시 적용(#140). 복원 뒤 웹 없이 "
                + "띄운 명령이 서명을 확인하고 owner가 yes를 준 줄에 대해서만 부른다. api는 참조할 수 없다"));
    }

    @Test
    void 대상_클래스를_찾는다() {
        // 찾는 방법이 조용히 깨져 아무것도 검사하지 않는 일을 막는다. 새 클래스가 생겨도 고칠 필요는 없다.
        assertThat(inventory()).extracting(ServiceMethod::name)
                .contains("AccountService.list", "LedgerService.create", "TransactionService.get",
                        "BalanceQuery.balance", "MonthlyStatsQuery.monthly", "LedgerAccess.requireMember");
    }

    @Test
    void 호출자를_받지_않는_공개_메서드는_허용_목록에만_있다() {
        Set<String> withoutActor = inventory().stream()
                .filter(method -> !method.actorFirst())
                .map(ServiceMethod::name)
                .collect(Collectors.toSet());

        assertThat(withoutActor)
                .as("첫 인자가 UUID actorId가 아닌 공개 메서드. 새 메서드라면 actorId를 받아 권한을 확인하게 하고, "
                        + "지워졌거나 이름이 바뀐 것이라면 허용 목록을 고친다")
                .containsExactlyInAnyOrderElementsOf(NO_ACTOR_ALLOWED.keySet());
    }

    /** 호출자를 받는 공개 메서드의 이름. {@link CrossLedgerAccessTest}의 표가 모두 다뤄야 한다. */
    static Set<String> actorMethodNames() {
        return inventory().stream()
                .filter(ServiceMethod::actorFirst)
                .map(ServiceMethod::name)
                .collect(Collectors.toSet());
    }

    /** main 코드에서 빈이 되는 클래스(설정과 컨트롤러 제외)에 선언된 공개 메서드 전부. */
    static List<ServiceMethod> inventory() {
        return new ClassFileImporter()
                .withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
                .importPackages(ROOT)
                .stream()
                .filter(ServiceMethodInventoryTest::isServiceOrQuery)
                .map(JavaClass::reflect)
                .flatMap(type -> Arrays.stream(type.getDeclaredMethods())
                        .filter(method -> Modifier.isPublic(method.getModifiers()) && !method.isSynthetic())
                        .map(method -> ServiceMethod.of(type, method)))
                .distinct()
                .sorted(Comparator.comparing(ServiceMethod::name))
                .toList();
    }

    private static boolean isServiceOrQuery(JavaClass type) {
        return !type.isInterface()
                && !type.isAnnotation()
                && type.isMetaAnnotatedWith(Component.class)
                && !type.isMetaAnnotatedWith(Configuration.class)
                && !type.isMetaAnnotatedWith(Controller.class);
    }

    /**
     * @param name       "클래스.메서드". 같은 이름의 메서드가 여럿이면 하나로 보고, 하나라도 호출자를 받지 않으면
     *                   둘 다 목록에 남아 규칙에 걸린다
     * @param actorFirst 첫 인자가 {@code UUID actorId}인가
     */
    record ServiceMethod(String name, boolean actorFirst) {

        static ServiceMethod of(Class<?> type, Method method) {
            return new ServiceMethod(type.getSimpleName() + "." + method.getName(), startsWithActor(method));
        }

        private static boolean startsWithActor(Method method) {
            if (method.getParameterCount() == 0) {
                return false;
            }
            Parameter first = method.getParameters()[0];
            assertThat(first.isNamePresent())
                    .as("인자 이름을 읽으려면 -parameters로 컴파일해야 한다(스프링 부트 Gradle 플러그인의 기본값)")
                    .isTrue();
            return first.getType() == UUID.class && first.getName().equals("actorId");
        }
    }
}
