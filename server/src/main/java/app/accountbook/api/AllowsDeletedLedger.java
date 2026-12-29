package app.accountbook.api;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * 장부 경로의 핸들러가 삭제된 장부에서도 통과한다는 표시(ADR 009 결정 3, 계약 4.1절, #614). {@link LedgerMemberInterceptor}는
 * 삭제된 장부의 구성원에게 {@code 403 NO_LONGER_MEMBER}를 주는데, 이 표시가 있는 핸들러(복구)만 그 판정을 건너뛰고 역할
 * 판정으로 간다. 권한 단계는 따로 정한다(복구는 {@link OwnerOnly}). 핸들러는 {@code docs/dev/phase2-contract.md} 4절의 표에서
 * "삭제된 장부에서도 통과"인 경로와 같아야 한다({@code LedgerPermissionTableTest}).
 */
@Documented
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
@interface AllowsDeletedLedger {
}
