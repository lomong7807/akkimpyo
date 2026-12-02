package app.accountbook.category;

import app.accountbook.ledger.LedgerContentPurge;
import java.util.UUID;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

/**
 * 장부 한 개의 카테고리를 지운다(#506). 그 장부의 거래(라인)를 지운 뒤에 불린다. 상위를 가리키는 FK가 있어 하위를 먼저 지운다.
 * 부른 쪽의 트랜잭션에 참여한다.
 */
@Component
@Order(LedgerContentPurge.CATEGORIES)
class CategoryLedgerPurge implements LedgerContentPurge {

    private final CategoryRepository categoryRepository;

    CategoryLedgerPurge(CategoryRepository categoryRepository) {
        this.categoryRepository = categoryRepository;
    }

    @Override
    public void purge(UUID ledgerId) {
        categoryRepository.purgeChildrenOfLedger(ledgerId);
        categoryRepository.purgeLedger(ledgerId);
    }
}
