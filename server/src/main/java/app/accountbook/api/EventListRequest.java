package app.accountbook.api;

import app.accountbook.common.InvalidRequestException;
import app.accountbook.event.EventTransactionList;
import app.accountbook.transaction.TransactionKey;
import app.accountbook.transaction.TransactionListQuery;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * 이벤트의 거래 목록과 넣을 수 있는 거래의 쿼리 값(#620, 계약 3절). 거래 목록(#15)처럼 형식만 보고 틀린 입력란을 모두 모아
 * 한 번에 알린다. limit의 범위는 서비스가 본다. 형식 오류는 이벤트를 찾기 전이라, 이 장부의 이벤트가 아니어도 쿼리가 틀리면
 * 400이다(거래 목록의 범위 오류와 같다). {@code membership}은 글자 그대로(대소문자 포함) 맞아야 하고, 있지만 빈 값도 형식
 * 오류다. {@code membership}을 읽지 못하면 cursor가 어느 목록의 것인지 알 수 없어 보지 않는다.
 *
 * @param membership 넣을 수 있는 거래면 null
 * @param after      cursor의 키. 첫 쪽이면 null
 */
record EventListRequest(EventTransactionList membership, int limit, TransactionKey after) {

    /** 넣을 수 있는 거래의 cursor에 쓰는 목록 이름. */
    static final String CANDIDATES = "CANDIDATES";

    static EventListRequest transactions(UUID ledgerId, UUID eventId, String membership, String limit, String cursor) {
        List<InvalidRequestException> errors = new ArrayList<>();
        Optional<EventTransactionList> chosen = membership == null ? Optional.of(EventTransactionList.BOUND)
                : Arrays.stream(EventTransactionList.values()).filter(value -> value.name().equals(membership))
                        .findFirst();
        if (chosen.isEmpty()) {
            errors.add(TransactionListRequest.invalidFormat("membership", "membership은 BOUND나 EXCLUDED입니다."));
        }
        int size = size(limit, errors);
        TransactionKey after = chosen.map(value -> after(cursor, ledgerId, eventId, value.name(), errors)).orElse(null);
        if (!errors.isEmpty()) {
            throw InvalidRequestException.ofAll(errors);
        }
        return new EventListRequest(chosen.orElseThrow(), size, after);
    }

    static EventListRequest candidates(UUID ledgerId, UUID eventId, String limit, String cursor) {
        List<InvalidRequestException> errors = new ArrayList<>();
        int size = size(limit, errors);
        TransactionKey after = after(cursor, ledgerId, eventId, CANDIDATES, errors);
        if (!errors.isEmpty()) {
            throw InvalidRequestException.ofAll(errors);
        }
        return new EventListRequest(null, size, after);
    }

    /** 다음 쪽의 cursor를 만들 때 쓰는 목록 이름. */
    String list() {
        return membership == null ? CANDIDATES : membership.name();
    }

    private static int size(String limit, List<InvalidRequestException> errors) {
        if (limit == null) {
            return TransactionListQuery.MAX_LIMIT;
        }
        Optional<Integer> parsed = TransactionListRequest.parsed(TransactionListRequest.INTEGER, limit, Integer::parseInt);
        if (parsed.isEmpty()) {
            errors.add(TransactionListRequest.invalidFormat("limit", "limit은 정수입니다."));
        }
        return parsed.orElse(0);
    }

    private static TransactionKey after(String cursor, UUID ledgerId, UUID eventId, String list,
                                        List<InvalidRequestException> errors) {
        if (cursor == null) {
            return null;
        }
        Optional<TransactionKey> key = TransactionCursor.decode(cursor, ledgerId, eventId, list);
        if (key.isEmpty()) {
            errors.add(TransactionListRequest.invalidFormat("cursor", "이 목록에서 받은 cursor가 아닙니다."));
        }
        return key.orElse(null);
    }
}
