package app.accountbook.transaction;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * 변경 이력의 전후 값. 이 레코드의 JSON이 그대로 저장되고 저장된 이력은 고치지 않는다(ADR 007 결정 3, 4).
 * 읽기 모델이나 API 응답의 모양이 바뀌어도 따라 바꾸지 않는다. 필드를 바꾸면 {@link #FORMAT_VERSION}을 올리고
 * 읽는 쪽이 버전별로 해석한다.
 *
 * <p>사람, 계좌, 카테고리는 id로만 적는다. 이름, 이메일, 토큰, 요청 정보, 기기 값은 넣지 않는다.
 */
record ChangeLogValue(
        UUID id,
        UUID ledgerId,
        TransactionType type,
        LocalDate occurredOn,
        LocalTime occurredTime,
        String payee,
        String memo,
        TransactionStatus status,
        UUID createdBy,
        UUID paidBy,
        RefundKind refundKind,
        EventMode eventMode,
        UUID manualEventId,
        long version,
        boolean deleted,
        Instant createdAt,
        Instant updatedAt,
        List<Line> lines) {

    /**
     * 전후 값의 형식 버전. 이력 행마다 같이 저장한다. 1에는 {@code refundKind}가 없다. 2에서 더했다(#8). 바뀐 것은
     * 이 칸뿐이라 같은 레코드로 읽는다. 이벤트 소속이 둘 다 자동인 행은 지금도 2로 쓴다({@link #WITH_EVENT}).
     */
    static final short FORMAT_VERSION = 2;

    /**
     * 이벤트 소속({@code eventMode}, {@code manualEventId})을 더한 형식(#619). 전후 어느 한쪽이라도 소속이 자동이 아닐 때만
     * 쓴다. 그래서 소속을 건드리지 않은 거래의 이력은 이 형식을 모르는 바로 전 버전 앱도 읽는다(ADR 007 결정 4, 6).
     */
    static final short WITH_EVENT = 3;

    private static final short WITHOUT_REFUND_KIND = 1;

    private static final List<String> EVENT_FIELDS = List.of("eventMode", "manualEventId");

    /** 이력 전용이다. 스프링의 매퍼는 API 형식(ADR 002)에 맞춰 설정이 바뀔 수 있어 쓰지 않는다. */
    private static final JsonMapper MAPPER = JsonMapper.builder().build();

    static ChangeLogValue of(Transaction tx) {
        return new ChangeLogValue(
                tx.getId(),
                tx.getLedgerId(),
                tx.getType(),
                tx.getOccurredOn(),
                tx.getOccurredTime(),
                tx.getPayee(),
                tx.getMemo(),
                tx.getStatus(),
                tx.getCreatedBy(),
                tx.getPaidBy(),
                tx.getRefundKind(),
                tx.getEventMode(),
                tx.getManualEventId(),
                tx.getVersion(),
                tx.isDeleted(),
                tx.getCreatedAt(),
                tx.getUpdatedAt(),
                tx.getLines().stream().map(Line::of).toList());
    }

    /** 카테고리 삭제로 옮긴 뒤의 값(#3): 그 카테고리들의 라인만 바꾸고 version을 1 올린다. DB에 쓰는 변경과 같다. */
    ChangeLogValue withCategoryMoved(Set<UUID> categoryIds, UUID targetCategoryId, Instant movedAt) {
        return new ChangeLogValue(id, ledgerId, type, occurredOn, occurredTime, payee, memo, status, createdBy, paidBy,
                refundKind, eventMode, manualEventId, version + 1, deleted, createdAt, movedAt, lines.stream()
                .map(line -> line.categoryId() != null && categoryIds.contains(line.categoryId())
                        ? new Line(line.accountId(), targetCategoryId, line.amount())
                        : line)
                .toList());
    }

    /** 이 형식 버전으로 저장할 JSON. 형식 2는 이벤트 소속 칸을 뺀다. 그래서 #619 전에 쓰던 JSON과 같다. */
    JsonNode toJson(short formatVersion) {
        ObjectNode json = MAPPER.valueToTree(this);
        if (formatVersion != WITH_EVENT) {
            json.remove(EVENT_FIELDS);
        }
        return json;
    }

    /** 전후 값의 형식 버전. 어느 한쪽이라도 이벤트 소속이 자동이 아니면 {@link #WITH_EVENT}다. 값이 없는 쪽은 보지 않는다. */
    static short formatVersionOf(ChangeLogValue before, ChangeLogValue after) {
        return hasEvent(before) || hasEvent(after) ? WITH_EVENT : FORMAT_VERSION;
    }

    private static boolean hasEvent(ChangeLogValue value) {
        return value != null && value.eventMode != null && value.eventMode != EventMode.AUTO;
    }

    /**
     * 저장된 전후 값을 그 행의 형식 버전으로 읽는다(ADR 007 결정 4). 값이 없으면({@code CREATE}의 전 값, 완전 삭제 기록)
     * null이다. 형식 2 이하에는 이벤트 소속 칸이 없어 {@code eventMode}와 {@code manualEventId}가 null이다. 형식 2는 소속이
     * 전후 모두 자동일 때 쓰므로 null은 자동이라는 뜻이다. 버전 1 행은 고치지 않고 읽을 때 환불 구분을 채운다: 지출이고 라인 금액이 양수면 {@code REFUND}, 아니면
     * null이다. #8 전에는 양수 지출 라인이 곧 환불이었다. V24가 거래 행을 옮긴 규칙과 같다(dba 확인, #102).
     */
    static ChangeLogValue read(short formatVersion, JsonNode json) {
        if (formatVersion != WITH_EVENT && formatVersion != FORMAT_VERSION && formatVersion != WITHOUT_REFUND_KIND) {
            throw new IllegalStateException("모르는 이력 형식 버전: " + formatVersion);
        }
        if (json == null || json.isNull()) {
            return null;
        }
        ChangeLogValue value = MAPPER.treeToValue(json, ChangeLogValue.class);
        return formatVersion == WITHOUT_REFUND_KIND ? value.withRefundKind(refundKindBefore8(value)) : value;
    }

    private static RefundKind refundKindBefore8(ChangeLogValue value) {
        boolean positiveExpense = value.type == TransactionType.EXPENSE
                && value.lines.stream().anyMatch(line -> line.amount() > 0);
        return positiveExpense ? RefundKind.REFUND : null;
    }

    private ChangeLogValue withRefundKind(RefundKind kind) {
        return new ChangeLogValue(id, ledgerId, type, occurredOn, occurredTime, payee, memo, status, createdBy, paidBy,
                kind, eventMode, manualEventId, version, deleted, createdAt, updatedAt, lines);
    }

    /** 분개 라인. amount는 부호가 있는 정수 원이다. */
    record Line(UUID accountId, UUID categoryId, long amount) {

        static Line of(TransactionLine line) {
            return new Line(line.getAccountId(), line.getCategoryId(), line.getAmount());
        }
    }
}
