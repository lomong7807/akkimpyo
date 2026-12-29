package app.accountbook;

import static org.assertj.core.api.Assertions.assertThat;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static com.tngtech.archunit.library.dependencies.SlicesRuleDefinition.slices;

import app.accountbook.account.AccountUsage;
import app.accountbook.category.CategoryUsage;
import app.accountbook.common.deletionlog.DeletionReplay;
import app.accountbook.ledger.LedgerContentPurge;
import app.accountbook.ledger.LedgerContentSeed;
import app.accountbook.ledger.LedgerCreatorLock;
import app.accountbook.ledger.WithdrawalStanding;
import app.accountbook.ledger.WithdrawnMemberTraces;
import com.tngtech.archunit.base.DescribedPredicate;
import com.tngtech.archunit.core.domain.JavaAccess;
import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchCondition;
import com.tngtech.archunit.lang.ArchRule;
import com.tngtech.archunit.lang.ConditionEvents;
import com.tngtech.archunit.lang.SimpleConditionEvent;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.springframework.data.repository.Repository;

/**
 * ADR 004(모듈 경계와 의존 규칙)의 결정 3, 4와, api가 권한을 확인하지 않는 길로 장부 데이터에 닿지 않는 것(#13)을 검사한다.
 * 모듈은 {@code app.accountbook} 바로 아래 패키지이고, 검사 대상은 main 코드만이다.
 */
@AnalyzeClasses(packages = ModuleBoundaryTest.ROOT, importOptions = ImportOption.DoNotIncludeTests.class)
class ModuleBoundaryTest {

    static final String ROOT = "app.accountbook";

    /**
     * ADR 004 결정 3: 모듈마다 참조해도 되는 다른 모듈. 방향을 더하거나 모듈을 추가할 때는 ADR을 먼저 고친다.
     */
    static final Map<String, Set<String>> ALLOWED = Map.ofEntries(
            Map.entry("common", Set.of()),
            Map.entry("ledger", Set.of("common")),
            Map.entry("account", Set.of("common", "ledger")),
            Map.entry("category", Set.of("common", "ledger")),
            Map.entry("transaction", Set.of("common", "account", "category", "ledger")),
            // 2단계(ADR 010). transaction → event는 순환이라 금지다.
            Map.entry("event", Set.of("common", "ledger", "transaction")),
            Map.entry("user", Set.of("common", "ledger", "category")),
            Map.entry("auth", Set.of("common", "user")),
            Map.entry("stats", Set.of("common", "account", "category", "event", "ledger", "transaction")),
            Map.entry("api", Set.of("common", "account", "auth", "category", "event", "ledger", "stats",
                    "transaction", "user")),
            Map.entry("demo", Set.of("common", "account", "category", "event", "ledger", "transaction", "user")));

    @ArchTest
    static final ArchRule 최상위_패키지_사이에_순환_의존이_없다 =
            slices().matching(ROOT + ".(*)..").should().beFreeOfCycles();

    @ArchTest
    static final ArchRule 모듈은_허용_목록에_있는_모듈만_참조한다 =
            classes().that().resideInAPackage(ROOT + ".*..").should(onlyDependOnAllowedModules());

    /**
     * 호출자(actorId)를 받지 않아 권한을 확인하지 않는 메서드 가운데 api가 부르면 안 되는 것(#13 구현 메모 3).
     * {@link ServiceMethodInventoryTest#NO_ACTOR_ALLOWED}의 나머지는 api가 호출자를 정하기 전에 부르는 것이다(토큰 확인, 로그인).
     */
    static final Set<String> NOT_FOR_API = Set.of("CategoryService.uncategorized", "UserService.createUser",
            "UserService.changePassword", "UserService.lockPasswordResetRecipient",
            "UserService.recordWithdrawal", "UserService.lockForPasswordReset", "UserService.resetPassword",
            "LedgerPurge.purge", "WithdrawnUsers.due", "WithdrawnUsers.lockDue", "WithdrawnUsers.deleteLedgers",
            "WithdrawnUsers.delete", "WithdrawnUsers.leaveSharedLedgers", "WithdrawnMembers.remove",
            "DeletionLog.record", "WithdrawnUsers.exists", "WithdrawnUsers.replayRequest",
            "WithdrawnUsers.replayCancel", "DeletionLogReplay.run");

    /**
     * api는 리포지토리, 삭제용 포트(AccountUsage, CategoryUsage, LedgerContentPurge, WithdrawnMemberTraces, DeletionReplay와
     * 그 구현), 장부 만들기용 포트(LedgerContentSeed와 그 구현), 소유권 넘기기·나가기·내보내기용 포트(WithdrawalStanding과 그
     * 구현, #685·#751), 장부 만들기의 잠금 포트(LedgerCreatorLock과 그 구현, #664), {@link #NOT_FOR_API}를 직접 쓰지 않는다.
     * 이것들은 구성원 확인을 하지 않으므로 서비스가 확인한 뒤에 부른다(security, PR #142 검토).
     */
    @ArchTest
    static final ArchRule api는_권한을_확인하지_않는_길로_데이터에_닿지_않는다 =
            noClasses().that().resideInAPackage(ROOT + ".api..")
                    .should().dependOnClassesThat().areAssignableTo(Repository.class)
                    .orShould().dependOnClassesThat().areAssignableTo(AccountUsage.class)
                    .orShould().dependOnClassesThat().areAssignableTo(CategoryUsage.class)
                    .orShould().dependOnClassesThat().areAssignableTo(LedgerContentPurge.class)
                    .orShould().dependOnClassesThat().areAssignableTo(WithdrawnMemberTraces.class)
                    .orShould().dependOnClassesThat().areAssignableTo(DeletionReplay.class)
                    .orShould().dependOnClassesThat().areAssignableTo(LedgerContentSeed.class)
                    .orShould().dependOnClassesThat().areAssignableTo(WithdrawalStanding.class)
                    .orShould().dependOnClassesThat().areAssignableTo(LedgerCreatorLock.class)
                    .orShould().accessTargetWhere(DescribedPredicate.describe("권한을 확인하지 않는 " + NOT_FOR_API,
                            (JavaAccess<?> access) -> NOT_FOR_API.contains(
                                    access.getTargetOwner().getSimpleName() + "." + access.getName())));

    /**
     * ADR 010 결정 3: 소속 규칙의 HQL 함수 이름({@code EventMembership.FUNCTION})을 event 밖의 main 파일에 글자로 적지 않는다.
     * ArchUnit은 클래스 참조만 보므로 HQL 글 속의 함수 이름은 잡지 못한다(#730). 다른 모듈은 event의 공개 상수로만 부른다.
     */
    @Test
    void HQL_함수_이름을_event_밖의_main_파일에_글자로_적지_않는다() throws Exception {
        java.lang.reflect.Field field = Class.forName(ROOT + ".event.EventMembership").getDeclaredField("FUNCTION");
        field.setAccessible(true);
        String function = (String) field.get(null);
        assertThat(function).isNotBlank();

        Path root = Path.of("src/main/java", ROOT.split("\\."));
        Path event = root.resolve("event");
        List<Path> found;
        try (Stream<Path> files = Files.walk(Path.of("src/main/java"))) {
            found = files.filter(path -> path.toString().endsWith(".java") && !path.startsWith(event))
                    .filter(path -> {
                        try {
                            return Files.readString(path).contains(function);
                        } catch (IOException e) {
                            throw new UncheckedIOException(e);
                        }
                    }).toList();
        }
        assertThat(found).as("event 밖에서 HQL 함수 이름 %s을 글자로 적은 파일", function).isEmpty();
    }

    private static ArchCondition<JavaClass> onlyDependOnAllowedModules() {
        return new ArchCondition<>("ADR 004 결정 3의 허용 목록에 있는 모듈만 참조한다") {
            @Override
            public void check(JavaClass source, ConditionEvents events) {
                String from = moduleOf(source).orElseThrow();
                Set<String> allowed = ALLOWED.get(from);
                if (allowed == null) {
                    events.add(SimpleConditionEvent.violated(source,
                            source.getName() + "의 모듈 " + from + "이 허용 목록에 없다. ADR 004를 먼저 고친다."));
                    return;
                }
                source.getDirectDependenciesFromSelf().forEach(dependency ->
                        moduleOf(dependency.getTargetClass())
                                .filter(to -> !to.equals(from) && !allowed.contains(to))
                                .ifPresent(to -> events.add(SimpleConditionEvent.violated(dependency,
                                        from + " → " + to + " 금지: " + dependency.getDescription()))));
            }
        };
    }

    /** {@code app.accountbook.account.Account} → {@code account}. 루트 패키지의 클래스와 바깥 클래스는 모듈이 없다. */
    private static Optional<String> moduleOf(JavaClass javaClass) {
        String packageName = javaClass.getPackageName();
        if (!packageName.startsWith(ROOT + ".")) {
            return Optional.empty();
        }
        return Optional.of(packageName.substring(ROOT.length() + 1).split("\\.")[0]);
    }
}
