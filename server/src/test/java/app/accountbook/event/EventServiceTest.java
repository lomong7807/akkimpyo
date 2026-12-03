package app.accountbook.event;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import app.accountbook.common.InvalidRequestException;
import app.accountbook.common.NotLedgerMemberException;
import app.accountbook.support.Fixtures;
import app.accountbook.support.IntegrationTest;
import app.accountbook.user.User;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 이벤트 만들기·고치기·지우기·목록(#611, 계약 3절). 기간은 장부 시간대의 벽시계 일시이고 시작 포함·종료 제외다(P-401).
 * 날짜 범위의 끝(오늘로부터 1년 뒤)은 시계를 멈춘 HTTP 테스트({@code EventHttpTest})가 본다.
 */
@IntegrationTest
class EventServiceTest {

    @Autowired EventService eventService;
    @Autowired EventQuery eventQuery;
    @Autowired Fixtures fixtures;
    @Autowired JdbcTemplate jdbc;

    UUID owner;
    UUID ledgerId;

    @BeforeEach
    void setUp() {
        User user = fixtures.user("owner@example.com");
        owner = user.getId();
        ledgerId = fixtures.personalLedgerId(user);
    }

    @Test
    void 만들면_이름은_앞뒤_공백을_지우고_분_단위_일시와_반복_거래_제외를_저장한다() {
        Event event = eventService.create(owner, ledgerId, command("  제주 여행 ", "2026-11-10 09:30",
                "2026-11-13 18:00", false));

        assertThat(jdbc.queryForMap("select ledger_id, name, starts_at, ends_at, exclude_recurring from event where id = ?",
                event.getId()))
                .containsEntry("ledger_id", ledgerId)
                .containsEntry("name", "제주 여행")
                .containsEntry("starts_at", Timestamp.valueOf("2026-11-10 09:30:00"))
                .containsEntry("ends_at", Timestamp.valueOf("2026-11-13 18:00:00"))
                .containsEntry("exclude_recurring", false);
        assertThat(event.getUpdatedAt()).isEqualTo(event.getCreatedAt());
    }

    /**
     * 있는 이벤트는 2026-11-10 10:00 ~ 2026-11-12 10:00이다. 종료와 다음 시작이 같으면 겹치지 않는다(종료 제외).
     * 1분이라도 걸치면 겹친다.
     */
    @ParameterizedTest(name = "{0} ~ {1}: 겹침 {2}")
    @CsvSource({
            "2026-11-08 10:00, 2026-11-10 10:00, false",
            "2026-11-12 10:00, 2026-11-13 00:00, false",
            "2026-11-08 10:00, 2026-11-10 10:01, true",
            "2026-11-12 09:59, 2026-11-13 00:00, true",
            "2026-11-11 00:00, 2026-11-11 12:00, true",
            "2026-11-01 00:00, 2026-11-20 00:00, true",
            "2026-11-10 10:00, 2026-11-12 10:00, true"})
    void 시작_포함_종료_제외로_겹침을_본다(String start, String end, boolean overlaps) {
        eventService.create(owner, ledgerId, command("있는 이벤트", "2026-11-10 10:00", "2026-11-12 10:00", true));

        assertOverlap(() -> eventService.create(owner, ledgerId, command("새 이벤트", start, end, true)), overlaps);
    }

    /** 자정과 월 경계(장부 시간대의 벽시계): 00:00에 끝난 이벤트 바로 뒤 00:00에 시작할 수 있다. */
    @ParameterizedTest(name = "{2} ~ {3}: 겹침 {4}")
    @CsvSource({
            "2026-11-20 00:00, 2026-11-21 00:00, 2026-11-21 00:00, 2026-11-21 12:00, false",
            "2026-11-20 00:00, 2026-11-21 00:00, 2026-11-19 23:59, 2026-11-20 00:01, true",
            "2026-11-20 00:00, 2026-11-21 00:00, 2026-11-19 12:00, 2026-11-20 00:00, false",
            "2026-10-31 23:00, 2026-11-01 00:00, 2026-11-01 00:00, 2026-11-01 09:00, false",
            "2026-10-31 23:00, 2026-11-01 00:00, 2026-10-31 23:59, 2026-11-01 00:30, true",
            "2026-11-30 22:00, 2026-12-01 00:00, 2026-12-01 00:00, 2026-12-02 00:00, false",
            "2026-11-30 22:00, 2026-12-01 00:00, 2026-11-30 23:59, 2026-12-01 00:01, true"})
    void 자정과_월_경계에서도_종료와_다음_시작이_같으면_겹치지_않는다(String existingStart, String existingEnd, String start,
                                                 String end, boolean overlaps) {
        eventService.create(owner, ledgerId, command("있는 이벤트", existingStart, existingEnd, true));

        assertOverlap(() -> eventService.create(owner, ledgerId, command("새 이벤트", start, end, true)), overlaps);
    }

    @Test
    void 다른_장부의_이벤트와는_겹쳐도_된다() {
        User other = fixtures.user("other@example.com");
        UUID otherLedger = fixtures.personalLedgerId(other);
        eventService.create(other.getId(), otherLedger, command("남의 여행", "2026-11-10 10:00", "2026-11-12 10:00", true));

        assertThatCode(() -> eventService.create(owner, ledgerId,
                command("내 여행", "2026-11-10 10:00", "2026-11-12 10:00", true))).doesNotThrowAnyException();
    }

    @Test
    void 고치면_자기_자신과는_겹치지_않고_다른_이벤트와는_겹침을_본다() {
        Event trip = eventService.create(owner, ledgerId, command("여행", "2026-11-10 10:00", "2026-11-12 10:00", true));
        Event next = eventService.create(owner, ledgerId, command("출장", "2026-11-12 10:00", "2026-11-14 10:00", true));

        Event renamed = eventService.update(owner, ledgerId, trip.getId(),
                command("가을 여행", "2026-11-10 08:00", "2026-11-12 10:00", false));

        assertThat(renamed.getName()).isEqualTo("가을 여행");
        assertThat(renamed.getStartsAt()).isEqualTo(LocalDateTime.of(2026, 11, 10, 8, 0));
        assertThat(renamed.isExcludeRecurring()).isFalse();
        assertOverlap(() -> eventService.update(owner, ledgerId, next.getId(),
                command("출장", "2026-11-12 09:59", "2026-11-14 10:00", true)), true);
        assertThat(jdbc.queryForObject("select starts_at from event where id = ?", LocalDateTime.class, next.getId()))
                .as("거부한 고치기는 저장하지 않는다").isEqualTo(LocalDateTime.of(2026, 11, 12, 10, 0));
    }

    @Test
    void 지우면_바로_없어지고_다시_지우면_404다() {
        Event trip = eventService.create(owner, ledgerId, command("여행", "2026-11-10 10:00", "2026-11-12 10:00", true));

        eventService.delete(owner, ledgerId, trip.getId());

        assertThat(jdbc.queryForObject("select count(*) from event where id = ?", Long.class, trip.getId())).isZero();
        assertThat(catchThrowableOfType(NotLedgerMemberException.class,
                () -> eventService.delete(owner, ledgerId, trip.getId()))).isNotNull();
        assertThatCode(() -> eventService.create(owner, ledgerId,
                command("같은 기간", "2026-11-10 10:00", "2026-11-12 10:00", true)))
                .as("지운 이벤트와는 겹치지 않는다").doesNotThrowAnyException();
    }

    @Test
    void 목록은_그_장부의_이벤트만_시작이_늦은_순이다() {
        Event early = eventService.create(owner, ledgerId, command("이른", "2026-10-01 00:00", "2026-10-02 00:00", true));
        Event late = eventService.create(owner, ledgerId, command("늦은", "2026-11-20 09:00", "2026-11-21 00:00", true));
        Event middle = eventService.create(owner, ledgerId, command("중간", "2026-11-01 00:00", "2026-11-02 00:00", true));
        User other = fixtures.user("other@example.com");
        UUID otherLedger = fixtures.personalLedgerId(other);
        eventService.create(other.getId(), otherLedger, command("남의", "2026-11-25 00:00", "2026-11-26 00:00", true));

        assertThat(eventQuery.list(owner, ledgerId)).extracting(item -> item.event().getId())
                .containsExactly(late.getId(), middle.getId(), early.getId());
    }

    @Test
    void 빠진_입력란을_모두_한_번에_알린다() {
        InvalidRequestException rejected = catchThrowableOfType(InvalidRequestException.class,
                () -> eventService.create(owner, ledgerId, new EventCommand(null, null, null, null, null, null)));

        assertThat(codes(rejected)).containsExactlyInAnyOrder("name:REQUIRED", "startDate:REQUIRED",
                "startTime:REQUIRED", "endDate:REQUIRED", "endTime:REQUIRED", "excludeRecurring:REQUIRED");
        assertThat(codes(catchThrowableOfType(InvalidRequestException.class,
                () -> eventService.create(owner, ledgerId, null)))).containsExactly(":REQUIRED");
    }

    @Test
    void 이름은_1자에서_30자다() {
        assertThatCode(() -> eventService.create(owner, ledgerId,
                command("가".repeat(30), "2026-11-01 00:00", "2026-11-02 00:00", true))).doesNotThrowAnyException();
        assertThat(codes(catchThrowableOfType(InvalidRequestException.class, () -> eventService.create(owner, ledgerId,
                command("가".repeat(31), "2026-11-03 00:00", "2026-11-04 00:00", true))))).containsExactly("name:TOO_LONG");
        assertThat(codes(catchThrowableOfType(InvalidRequestException.class, () -> eventService.create(owner, ledgerId,
                command(" 　", "2026-11-03 00:00", "2026-11-04 00:00", true))))).containsExactly("name:REQUIRED");
    }

    @ParameterizedTest(name = "{0} ~ {1}")
    @CsvSource({"2026-11-10 10:00, 2026-11-10 10:00", "2026-11-10 10:00, 2026-11-10 09:59",
            "2026-11-10 00:00, 2026-11-09 23:59"})
    void 종료가_시작보다_뒤가_아니면_종료일의_오류다(String start, String end) {
        assertThat(codes(catchThrowableOfType(InvalidRequestException.class,
                () -> eventService.create(owner, ledgerId, command("여행", start, end, true)))))
                .containsExactly("endDate:NOT_ALLOWED");
    }

    @Test
    void 날짜가_2000년_전이면_범위_밖이다() {
        assertThat(codes(catchThrowableOfType(InvalidRequestException.class, () -> eventService.create(owner, ledgerId,
                command("옛날", "1999-12-31 23:00", "2000-01-01 01:00", true))))).containsExactly("startDate:OUT_OF_RANGE");
        assertThatCode(() -> eventService.create(owner, ledgerId, command("처음", "2000-01-01 00:00", "2000-01-01 01:00",
                true))).doesNotThrowAnyException();
    }

    @Test
    void 시각은_분_단위다() {
        EventCommand withSeconds = new EventCommand("여행", LocalDate.of(2026, 11, 10), LocalTime.of(10, 0, 30),
                LocalDate.of(2026, 11, 12), LocalTime.of(10, 0), true);

        assertThat(codes(catchThrowableOfType(InvalidRequestException.class,
                () -> eventService.create(owner, ledgerId, withSeconds)))).containsExactly("startTime:INVALID_FORMAT");
    }

    @Test
    void 다른_입력란이_틀리면_겹침은_보지_않는다() {
        eventService.create(owner, ledgerId, command("여행", "2026-11-10 10:00", "2026-11-12 10:00", true));

        assertThat(codes(catchThrowableOfType(InvalidRequestException.class, () -> eventService.create(owner, ledgerId,
                command("", "2026-11-10 10:00", "2026-11-12 10:00", true))))).containsExactly("name:REQUIRED");
    }

    private void assertOverlap(Runnable request, boolean overlaps) {
        if (overlaps) {
            InvalidRequestException rejected = catchThrowableOfType(InvalidRequestException.class, request::run);
            assertThat(codes(rejected)).containsExactly("startDate:OVERLAP");
        } else {
            assertThatCode(request::run).doesNotThrowAnyException();
        }
    }

    private static List<String> codes(InvalidRequestException rejected) {
        assertThat(rejected).isNotNull();
        return rejected.errors().stream().map(error -> error.field() + ":" + error.code()).toList();
    }

    /** @param start {@code yyyy-MM-dd HH:mm} */
    static EventCommand command(String name, String start, String end, Boolean excludeRecurring) {
        LocalDateTime startsAt = LocalDateTime.parse(start.replace(' ', 'T'));
        LocalDateTime endsAt = LocalDateTime.parse(end.replace(' ', 'T'));
        return new EventCommand(name, startsAt.toLocalDate(), startsAt.toLocalTime(), endsAt.toLocalDate(),
                endsAt.toLocalTime(), excludeRecurring);
    }
}
