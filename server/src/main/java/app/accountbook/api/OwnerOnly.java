package app.accountbook.api;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * 장부 경로의 핸들러가 소유자만({@code OWNER})이라는 표시(ADR 009 결정 2, #610). {@link LedgerMemberInterceptor}가 읽어
 * 소유자가 아닌 구성원을 본문을 읽기 전에 403으로 막는다. 메서드가 {@code GET}이어도 소유자만이다. 서비스도 소유자인지 다시
 * 본다. 단 핸들러는 {@code docs/dev/phase2-contract.md} 4절의 표에서 소유자만인 경로와 같아야 한다
 * ({@code LedgerPermissionTableTest}).
 */
@Documented
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
@interface OwnerOnly {
}
