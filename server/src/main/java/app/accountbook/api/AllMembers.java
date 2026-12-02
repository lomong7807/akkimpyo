package app.accountbook.api;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * 장부 경로의 핸들러가 {@code GET}이 아닌데 구성원 전체({@code OWNER}, {@code MEMBER}, {@code VIEWER})라는 표시(ADR 009 결정 2,
 * 계약 4.1절, #615). 기본 규칙은 {@code GET}·{@code HEAD}가 아니면 편집 이상이라, 보기 전용도 해야 하는 쓰기(나가기)에만 붙인다.
 * {@link LedgerMemberInterceptor}가 읽는다. 핸들러는 {@code docs/dev/phase2-contract.md} 4절의 표에서 {@code GET}이 아닌데
 * 구성원 전체인 경로와 같아야 한다({@code LedgerPermissionTableTest}).
 */
@Documented
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
@interface AllMembers {
}
