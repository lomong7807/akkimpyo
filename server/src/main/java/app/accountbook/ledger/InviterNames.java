package app.accountbook.ledger;

import java.util.Optional;
import java.util.UUID;

/**
 * 초대 보기(#617)가 초대한 사람의 표시 이름을 읽는 포트. ledger는 user를 참조할 수 없어(ADR 004) user가 구현한다.
 * {@link LedgerInviteService}가 쓸 수 있는({@link InviteStatus#USABLE}) 초대로 판정한 뒤 그 초대를 만든 사람에게만 부른다.
 * 권한을 확인하지 않으므로 api가 쓰지 않는다(ModuleBoundaryTest).
 */
public interface InviterNames {

    /** 그 사용자의 표시 이름. 사용자가 없으면(그 사이에 영구 삭제됨) 비어 있다. */
    Optional<String> displayName(UUID userId);
}
