package app.accountbook.ledger;

import app.accountbook.common.FieldErrorCode;
import app.accountbook.common.InvalidRequestException;
import app.accountbook.common.InvalidStateException;
import app.accountbook.common.Names;
import app.accountbook.common.NotFoundException;
import app.accountbook.common.NotLedgerMemberException;
import app.accountbook.common.NotLedgerOwnerException;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class LedgerService {

    private final LedgerRepository ledgerRepository;
    private final LedgerMemberRepository memberRepository;
    private final LedgerContentSeed contentSeed;

    LedgerService(LedgerRepository ledgerRepository, LedgerMemberRepository memberRepository,
                  LedgerContentSeed contentSeed) {
        this.ledgerRepository = ledgerRepository;
        this.memberRepository = memberRepository;
        this.contentSeed = contentSeed;
    }

    /**
     * 호출자가 구성원인 장부와 호출자의 권한(#30, F-009). 먼저 속한 장부가 앞이고, 같은 시각이면 장부 id 순이다.
     * 장부 수와 무관하게 조회 한 번이다. 없으면 빈 목록이다.
     */
    @Transactional(readOnly = true)
    public List<LedgerMembership> memberships(UUID actorId) {
        return memberRepository.findMemberships(actorId);
    }

    /**
     * 내 장부 목록(계약 2절 {@code GET /api/v1/ledgers}, #610). 순서는 {@link #memberships}와 같고 구성원 수가 붙는다.
     * 장부 수와 무관하게 조회 한 번이다. {@code deleted}면 내가 소유한 삭제된 장부인데, 장부 삭제(#614) 전에는 삭제된 장부가
     * 없어 빈 목록이다. 장부 삭제가 이 둘을 나눈다.
     */
    @Transactional(readOnly = true)
    public List<LedgerSummary> list(UUID actorId, boolean deleted) {
        return deleted ? List.of() : memberRepository.findSummaries(actorId);
    }

    /**
     * 장부 하나를 만든다(ADR 009 결정 5, #610): 장부(Asia/Seoul), 호출자를 소유자로 한 구성원 행, 처음 내용
     * ({@link LedgerContentSeed}, 기본 카테고리와 미분류)을 한 트랜잭션으로 넣는다. 중간에 실패하면 아무것도 남지 않는다.
     * 가입({@code 내 가계부})과 {@code POST /api/v1/ledgers}가 같이 쓴다. 가입은 사용자를 만든 트랜잭션에서 부른다.
     * 이름은 P-214의 글자 규칙으로 맞춘 1~{@value Ledger#NAME_MAX_LENGTH}자이고 다른 장부와 겹쳐도 된다.
     * 같은 요청이 두 번 오면 장부가 둘 생긴다(계약에 재전송 구분이 없다).
     */
    @Transactional
    public LedgerSummary create(UUID actorId, String rawName) {
        String name = Names.normalize(rawName, Ledger.NAME_MAX_LENGTH);
        Ledger ledger = ledgerRepository.save(Ledger.of(name, Ledger.DEFAULT_TIMEZONE));
        memberRepository.save(LedgerMember.of(ledger.getId(), actorId, LedgerRole.OWNER));
        contentSeed.seed(ledger.getId());
        return new LedgerSummary(ledger.getId(), ledger.getName(), LedgerRole.OWNER, 1);
    }

    /**
     * 장부 이름 바꾸기(계약 3절 {@code PUT} 장부 자신, #610). 소유자만이다. 구성원이 아니면(장부가 없어도)
     * {@link NotLedgerMemberException}, 구성원이지만 소유자가 아니면 {@link NotLedgerOwnerException}이다.
     * 이름 규칙은 만들기와 같고 같은 이름이어도 된다. version은 없고 나중 저장이 덮어쓴다.
     * 역할을 읽은 뒤 저장하기 전에 소유권이 넘어간 요청 하나는 통과할 수 있다(장부 행을 잠그지 않는다).
     */
    @Transactional
    public LedgerSummary rename(UUID actorId, UUID ledgerId, String rawName) {
        LedgerRole role = memberRepository.findByLedgerIdAndUserId(ledgerId, actorId).map(LedgerMember::getRole)
                .orElseThrow(NotLedgerMemberException::new);
        if (role != LedgerRole.OWNER) {
            throw new NotLedgerOwnerException();
        }
        String name = Names.normalize(rawName, Ledger.NAME_MAX_LENGTH);
        Ledger ledger = ledgerRepository.findById(ledgerId).orElseThrow(NotLedgerMemberException::new);
        ledger.rename(name);
        return new LedgerSummary(ledger.getId(), ledger.getName(), role, memberRepository.countByLedgerId(ledgerId));
    }

    /**
     * 구성원 권한 바꾸기(계약 3절 {@code PUT /members/{userId}/role}, #613, F-810). 소유자만이고 대상은 편집 가능
     * ({@link LedgerRole#MEMBER})이나 보기 전용({@link LedgerRole#VIEWER})이 된다. 판정 순서는 계약 3절을 따른다.
     * <ol>
     *   <li>장부 행을 FOR UPDATE로 잠근 뒤 내 역할을 읽는다(ADR 009 결정 6). 구성원이 아니면(장부가 없어도)
     *       {@link NotLedgerMemberException}, 소유자가 아니면 {@link NotLedgerOwnerException}. 소유자가 아닌 구성원과 지난
     *       구성원의 빠른 거절은 장부 경로의 인터셉터가 하고, 잠근 뒤의 이 판정이 기준이다. 그사이 소유권이 넘어갔으면
     *       {@link NotLedgerOwnerException}이다.</li>
     *   <li>대상은 이 장부의 구성원에서만 찾는다. 없으면(다른 장부의 사용자여도) {@link NotFoundException}.</li>
     *   <li>값: 비었으면 {@code role} {@link FieldErrorCode#REQUIRED}, 소유자로 바꾸려 하면 {@link FieldErrorCode#NOT_ALLOWED}
     *       (소유권 넘기기는 따로 있다).</li>
     *   <li>대상이 소유자이거나 나 자신이면 {@link InvalidStateException}(409). 소유자는 나뿐이라 둘은 같은 경우다.</li>
     * </ol>
     * 같은 권한으로 바꿔도 성공이다. 바꾼 대상 행을 돌려준다.
     */
    @Transactional
    public LedgerMember changeRole(UUID actorId, UUID ledgerId, UUID userId, @Nullable LedgerRole role) {
        ledgerRepository.lockForMemberChange(ledgerId).orElseThrow(NotLedgerMemberException::new);
        requireOwnerRole(memberRepository.findByLedgerIdAndUserId(ledgerId, actorId)
                .orElseThrow(NotLedgerMemberException::new).getRole());
        LedgerMember target = memberRepository.findByLedgerIdAndUserId(ledgerId, userId)
                .orElseThrow(NotFoundException::new);
        if (role == null) {
            throw new InvalidRequestException("role", FieldErrorCode.REQUIRED, "권한을 골라 주세요.");
        }
        if (role == LedgerRole.OWNER) {
            throw new InvalidRequestException("role", FieldErrorCode.NOT_ALLOWED, "소유자로는 바꿀 수 없어요.");
        }
        if (target.getUserId().equals(actorId) || target.getRole() == LedgerRole.OWNER) {
            throw new InvalidStateException("소유자의 권한은 바꿀 수 없어요.");
        }
        target.changeRole(role);
        return target;
    }

    private static void requireOwnerRole(LedgerRole role) {
        if (role != LedgerRole.OWNER) {
            throw new NotLedgerOwnerException();
        }
    }
}
