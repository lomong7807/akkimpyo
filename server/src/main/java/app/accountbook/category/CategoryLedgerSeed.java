package app.accountbook.category;

import app.accountbook.common.Times;
import app.accountbook.ledger.LedgerContentSeed;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * 새 장부에 기본 카테고리(P-223: 지출 11개, 수입 4개, 지출과 수입의 미분류)를 명세 순서대로 넣는다({@link DefaultCategories}).
 * 가입과 장부 만들기가 같이 쓴다. 부른 쪽의 트랜잭션에 참여한다. 이미 기본 카테고리가 있는 장부에 다시 부르면
 * DB 유일 제약(uq_category_system, uq_category_name)에 걸려 실패한다.
 */
@Component
class CategoryLedgerSeed implements LedgerContentSeed {

    private final CategoryRepository categoryRepository;

    CategoryLedgerSeed(CategoryRepository categoryRepository) {
        this.categoryRepository = categoryRepository;
    }

    @Override
    public void seed(UUID ledgerId) {
        categoryRepository.saveAllAndFlush(DefaultCategories.forLedger(ledgerId, Times.now()));
    }
}
