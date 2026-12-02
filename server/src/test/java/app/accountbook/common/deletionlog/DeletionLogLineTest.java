package app.accountbook.common.deletionlog;

import static org.assertj.core.api.Assertions.assertThat;

import app.accountbook.support.TestAccessTokens;
import java.time.Instant;
import java.util.UUID;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.ValueSource;

/** 기록 한 줄의 모양과 서명(#140, security). 키가 없으면 다시 적용할 수 있는 줄을 만들거나 고칠 수 없다. */
class DeletionLogLineTest {

    static final UUID TARGET = UUID.fromString("0b6a4f1e-4d2c-4f7e-9a51-3c2d1e0f9a8b");
    static final Instant AT = Instant.parse("2026-12-02T01:02:03.456789Z");

    final DeletionLogLine line = TestDeletionLog.line();

    @ParameterizedTest
    @EnumSource(DeletionKind.class)
    void 쓴_줄을_읽으면_같은_기록이다(DeletionKind kind) {
        DeletionRecord record = new DeletionRecord(kind, TARGET, AT);

        DeletionLogLine.Parsed parsed = line.parse(line.format(record));

        assertThat(parsed.isValid()).isTrue();
        assertThat(parsed.record()).isEqualTo(record);
    }

    /** 대상 id, 종류, 시각과 서명뿐이다. 내용 값과 그 일을 한 사람의 id를 담을 칸이 없다. */
    @Test
    void 줄은_판_종류_대상_시각_서명_다섯_칸이고_줄바꿈이_없다() {
        String text = line.format(new DeletionRecord(DeletionKind.TRANSACTION_PURGE, TARGET, AT));

        assertThat(text).doesNotContain("\n", "\r");
        assertThat(text.split("\t", -1)).hasSize(5)
                .startsWith("v1", "TRANSACTION_PURGE", TARGET.toString(), "2026-12-02T01:02:03.456789Z");
    }

    /** 가짜 줄 한 줄로 멀쩡한 데이터를 지우거나, 가짜 취소로 지우기로 한 계정을 되살리지 못한다. */
    @ParameterizedTest
    @EnumSource(DeletionKind.class)
    void 다른_키로_서명한_줄은_맞지_않는다(DeletionKind kind) {
        DeletionLogLine forger = new DeletionLogLine(new SecretKeySpec(TestAccessTokens.randomKey(32), "HmacSHA256"));

        DeletionLogLine.Parsed parsed = line.parse(forger.format(new DeletionRecord(kind, TARGET, AT)));

        assertThat(parsed.isValid()).isFalse();
        assertThat(parsed.problem()).isEqualTo("서명이 맞지 않음");
    }

    /** 서명한 줄의 칸 하나만 바꿔도 맞지 않는다: 종류(취소를 신청으로), 대상, 시각(유예 기산점). */
    @Test
    void 서명한_줄의_칸을_바꾸면_맞지_않는다() {
        String text = line.format(new DeletionRecord(DeletionKind.WITHDRAWAL_CANCEL, TARGET, AT));
        UUID other = UUID.fromString("7f000000-0000-4000-8000-000000000001");

        assertThat(line.parse(text.replace("WITHDRAWAL_CANCEL", "WITHDRAWAL_REQUEST")).problem())
                .isEqualTo("서명이 맞지 않음");
        assertThat(line.parse(text.replace(TARGET.toString(), other.toString())).problem())
                .isEqualTo("서명이 맞지 않음");
        assertThat(line.parse(text.replace("2026-12-02T01:02:03.456789Z", "2026-11-02T01:02:03.456789Z")).problem())
                .isEqualTo("서명이 맞지 않음");
    }

    @Test
    void 서명을_바꾸거나_지우면_맞지_않는다() {
        String text = line.format(new DeletionRecord(DeletionKind.TRANSACTION_PURGE, TARGET, AT));
        String body = text.substring(0, text.lastIndexOf('\t'));
        String signature = text.substring(text.lastIndexOf('\t') + 1);
        String flipped = (signature.charAt(0) == 'A' ? "B" : "A") + signature.substring(1);

        assertThat(line.parse(body + "\t" + flipped).isValid()).isFalse();
        assertThat(line.parse(body + "\t").isValid()).isFalse();
        assertThat(line.parse(body + "\t!!!").isValid()).isFalse();
    }

    /** 끝이 잘린 줄(쓰다가 서버가 죽음)과 깨진 줄은 이유만 주고 예외를 내지 않는다. 이유에 줄의 값이 없다. */
    @ParameterizedTest
    @ValueSource(strings = {"", "v1", "v1\tTRANSACTION_PURGE\t0b6a4f1e", "v2\tA\tB\tC\tD",
            "v1\tTRANSACTION_PURGE\t0b6a4f1e-4d2c-4f7e-9a51-3c2d1e0f9a8b\t2026-12-02T01:02:03Z\tabc\textra"})
    void 깨진_줄은_맞지_않는다고_알린다(String text) {
        DeletionLogLine.Parsed parsed = line.parse(text);

        assertThat(parsed.isValid()).isFalse();
        assertThat(parsed.problem()).doesNotContain("0b6a4f1e", "TRANSACTION_PURGE");
    }

    /** 키를 가진 쪽이 잘못 만든 줄(모르는 종류, 깨진 id)도 다시 적용하지 않는다. */
    @ParameterizedTest
    @ValueSource(strings = {"v1\tLEDGER_DELETE\t0b6a4f1e-4d2c-4f7e-9a51-3c2d1e0f9a8b\t2026-12-02T01:02:03Z",
            "v1\tTRANSACTION_PURGE\tnot-a-uuid\t2026-12-02T01:02:03Z",
            "v1\tTRANSACTION_PURGE\t0b6a4f1e-4d2c-4f7e-9a51-3c2d1e0f9a8b\t2026-12-02 01:02:03"})
    void 서명은_맞아도_칸을_읽을_수_없으면_맞지_않는다(String body) {
        DeletionLogLine.Parsed parsed = line.parse(body + "\t" + TestDeletionLog.signWithTestKey(body));

        assertThat(parsed.isValid()).isFalse();
        assertThat(parsed.problem()).isEqualTo("서명은 맞지만 칸을 읽을 수 없음");
    }
}
