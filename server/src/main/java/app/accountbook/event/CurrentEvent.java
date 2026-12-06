package app.accountbook.event;

import java.util.UUID;

/**
 * 거래가 지금 소속된 이벤트(계약 3절의 거래 응답 {@code event}, #619). api가 거래 응답에 붙인다.
 *
 * @param id   이벤트 id
 * @param name 이벤트 이름
 */
public record CurrentEvent(UUID id, String name) {

    /** 로그에 이벤트 이름이 나가지 않게 한다(ADR 001 결정 10). */
    @Override
    public String toString() {
        return "CurrentEvent[" + id + "]";
    }
}
