package app.accountbook.api;

import app.accountbook.common.FieldErrorCode;
import app.accountbook.common.InvalidRequestException;
import app.accountbook.ledger.LedgerDates;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import org.springframework.http.MediaType;

/**
 * 내보내기의 쿼리 값(#57 요청 계약). 있는지, 형식, 날짜의 범위(0001-01-01~9999-12-31)를 보고 틀린 입력란을 모두 모아 한 번에
 * 알린다. 시작일과 종료일의 앞뒤는 조회가 본다. 거래 목록(#15)처럼 같은 이름을 두 번 보낸 값은 형식 오류이고 {@code format}은
 * 빈 값도 형식 오류다.
 *
 * <p>{@code from}과 {@code to}를 둘 다 비우면(빠지거나 빈 값) 장부 전체 기간이다(#379). 하나만 비우면 비운 쪽이
 * {@code REQUIRED}다.
 *
 * @param format 소문자 {@code csv}와 {@code xlsx}만 받는다
 * @param from   시작일, {@code to}는 종료일(둘 다 포함). 장부 시간대의 달력 날짜이고 거래의 날짜와 그대로 비교한다(P-202).
 *               장부 전체이면 둘 다 {@code null}이다
 */
record ExportRequest(Format format, LocalDate from, LocalDate to) {

    /** 받는 날짜의 범위. 조회가 종료일 다음 날을 구하므로 넘치지 않게 끝을 둔다(dba 검토, #344). */
    private static final LocalDate FIRST = LocalDate.of(1, 1, 1);
    private static final LocalDate LAST = LocalDate.of(9999, 12, 31);

    /** "오늘"의 시간대. 화면의 날짜 고르기와 같은 범위(2000-01-01부터 오늘로부터 1년 뒤, #606)를 서버도 검사한다. */
    private static final ZoneId ZONE = ZoneId.of("Asia/Seoul");

    static ExportRequest of(String format, String from, String to, Clock clock) {
        List<InvalidRequestException> errors = new ArrayList<>();
        Optional<Format> chosen = Arrays.stream(Format.values())
                .filter(candidate -> candidate.extension().equals(format))
                .findFirst();
        if (chosen.isEmpty()) {
            errors.add(new InvalidRequestException("format",
                    format == null ? FieldErrorCode.REQUIRED : FieldErrorCode.INVALID_FORMAT, "format은 csv나 xlsx입니다."));
        }
        boolean wholeLedger = blank(from) && blank(to);
        // 한쪽만 비우면 비운 쪽은 빠진 값(REQUIRED)이다. date는 거래 검색도 쓰고 거기서 빈 값은 형식 오류라 여기서 바꾼다.
        Optional<LocalDate> start = wholeLedger ? Optional.empty() : date("from", blank(from) ? null : from, errors);
        Optional<LocalDate> end = wholeLedger ? Optional.empty() : date("to", blank(to) ? null : to, errors);
        start.ifPresent(day -> inRange("from", day, clock, errors));
        end.ifPresent(day -> inRange("to", day, clock, errors));
        if (!errors.isEmpty()) {
            throw InvalidRequestException.ofAll(errors);
        }
        return new ExportRequest(chosen.orElseThrow(), start.orElse(null), end.orElse(null));
    }

    /** 장부 전체 기간인지. 그러면 파일 이름의 기간은 내보낸 첫 거래와 마지막 거래의 날짜다(K-01 (5)). */
    boolean wholeLedger() {
        return from == null;
    }

    private static void inRange(String field, LocalDate day, Clock clock, List<InvalidRequestException> errors) {
        try {
            LedgerDates.requireInRange(field, field + "는", day, clock, ZONE);
        } catch (InvalidRequestException e) {
            errors.add(e);
        }
    }

    private static boolean blank(String text) {
        return text == null || text.isEmpty();
    }

    /** 날짜 하나. 거래 검색(#64)의 기간도 같은 형식과 범위다. 틀리면 그 입력란의 오류를 더하고 비어 있다. */
    static Optional<LocalDate> date(String field, String text, List<InvalidRequestException> errors) {
        Optional<LocalDate> parsed = text == null ? Optional.empty() : TransactionListRequest.date(text);
        if (parsed.isEmpty()) {
            errors.add(new InvalidRequestException(field,
                    text == null ? FieldErrorCode.REQUIRED : FieldErrorCode.INVALID_FORMAT, field + "는 YYYY-MM-DD입니다."));
        } else if (parsed.get().isBefore(FIRST) || parsed.get().isAfter(LAST)) {
            errors.add(new InvalidRequestException(field, FieldErrorCode.OUT_OF_RANGE,
                    field + "는 0001-01-01부터 9999-12-31까지입니다."));
            return Optional.empty();
        }
        return parsed;
    }

    /** 파일 형식. 쿼리 값과 확장자는 이름의 소문자다. */
    enum Format {
        CSV(new MediaType("text", "csv", StandardCharsets.UTF_8), CsvExport::open),
        XLSX(MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
                XlsxExport::open);

        final MediaType contentType;
        private final Opener opener;

        Format(MediaType contentType, Opener opener) {
            this.contentType = contentType;
            this.opener = opener;
        }

        String extension() {
            return name().toLowerCase(Locale.ROOT);
        }

        /** 머리를 쓰고 행을 받을 파일을 연다. */
        FileWriter open(OutputStream out) throws IOException {
            return opener.open(out);
        }
    }

    /** 행을 하나씩 받아 출력에 바로 쓰는 파일(#354). 행을 모아 두지 않고 출력은 닫지 않는다. */
    interface FileWriter {

        void write(ExportRow row) throws IOException;

        /** 남은 것을 다 쓴다. 이 뒤로는 쓰지 않는다. */
        void finish() throws IOException;
    }

    @FunctionalInterface
    private interface Opener {
        FileWriter open(OutputStream out) throws IOException;
    }
}
