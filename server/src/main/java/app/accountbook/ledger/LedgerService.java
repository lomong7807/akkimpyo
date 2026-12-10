package app.accountbook.ledger;

import app.accountbook.common.FieldErrorCode;
import app.accountbook.common.InvalidRequestException;
import app.accountbook.common.InvalidStateException;
import app.accountbook.common.LastLedgerException;
import app.accountbook.common.LedgerLimitReachedException;
import app.accountbook.common.Names;
import app.accountbook.common.NotFoundException;
import app.accountbook.common.NotLedgerMemberException;
import app.accountbook.common.NotLedgerOwnerException;
import app.accountbook.common.OwnerMustTransferException;
import app.accountbook.common.Times;
import java.util.ArrayList;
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
    private final LedgerInviteService inviteService;
    private final WithdrawalStanding withdrawalStanding;
    private final LedgerCreatorLock creatorLock;

    LedgerService(LedgerRepository ledgerRepository, LedgerMemberRepository memberRepository,
                  LedgerContentSeed contentSeed, LedgerInviteService inviteService,
                  WithdrawalStanding withdrawalStanding, LedgerCreatorLock creatorLock) {
        this.ledgerRepository = ledgerRepository;
        this.memberRepository = memberRepository;
        this.contentSeed = contentSeed;
        this.inviteService = inviteService;
        this.withdrawalStanding = withdrawalStanding;
        this.creatorLock = creatorLock;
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
     * 내 장부 목록(계약 2절 {@code GET /api/v1/ledgers}, #610). 살아 있는 장부만이고 순서는 {@link #memberships}와 같으며
     * 구성원 수가 붙는다. {@code deleted}면 내가 소유한 삭제된 장부만이고 최근에 삭제한 것이 앞이다(#614). 소유하지 않은
     * 삭제된 장부는 어느 쪽에도 없다. 장부 수와 무관하게 조회 한 번이다.
     */
    @Transactional(readOnly = true)
    public List<LedgerSummary> list(UUID actorId, boolean deleted) {
        return deleted ? memberRepository.findDeletedSummaries(actorId) : memberRepository.findSummaries(actorId);
    }

    /**
     * 장부 하나를 만든다(ADR 009 결정 5, #610): 장부(Asia/Seoul), 호출자를 소유자로 한 구성원 행, 처음 내용
     * ({@link LedgerContentSeed}, 기본 카테고리와 미분류)을 한 트랜잭션으로 넣는다. 중간에 실패하면 아무것도 남지 않는다.
     * 가입({@code 내 가계부}), 속한 장부가 없어진 구성원의 {@code 내 가계부}({@link #remove}, F-831),
     * {@code POST /api/v1/ledgers}({@link #createWithinLimit})가 같이 쓴다. 가입은 사용자를 만든 트랜잭션에서 부른다.
     * 소유한 장부 수의 상한은 여기서 보지 않는다(#664). 가입한 사람과 F-831의 대상은 소유한 장부가 없다.
     * 이름은 P-214의 글자 규칙으로 맞춘 1~{@value Ledger#NAME_MAX_LENGTH}자이고 다른 장부와 겹쳐도 된다.
     * 같은 요청이 두 번 오면 장부가 둘 생긴다(계약에 재전송 구분이 없다).
     */
    @Transactional
    public LedgerSummary create(UUID actorId, String rawName) {
        String name = Names.normalize(rawName, Ledger.NAME_MAX_LENGTH);
        return insert(actorId, name);
    }

    /**
     * {@code POST /api/v1/ledgers}의 장부 만들기(계약 2절, #664). 이름을 확인한 뒤 요청자의 사용자 행을
     * {@code FOR NO KEY UPDATE}로 잠그고({@link LedgerCreatorLock}) 소유한 장부를 센다. {@value Ledger#PER_OWNER_LIMIT}개면
     * {@link LedgerLimitReachedException}이고 아무것도 넣지 않는다. 아니면 {@link #create}와 같다.
     * 같은 사용자의 만들기가 겹치면 뒤에 온 쪽이 앞의 커밋을 기다렸다가 다시 세므로 상한을 넘지 않는다. 사용자 행을 장부 행보다
     * 먼저 잠가 영구 삭제(사용자 행 → 장부 행)와 같은 순서다(ADR 009 결정 6). 세는 것은 소유자 구성원 행이라 다른 사람의 장부에
     * 구성원으로 들어간 것은 들지 않고, 가입·F-831·소유권 넘겨받기로 생긴 장부는 든다. 같은 사람에게 오는 소유권 넘기기
     * ({@link #transferOwnership}, #753)도 그 사용자 행을 같은 세기로 잠그고 같은 상한을 보므로 둘이 겹쳐도 넘지 않는다.
     */
    @Transactional
    public LedgerSummary createWithinLimit(UUID actorId, String rawName) {
        String name = Names.normalize(rawName, Ledger.NAME_MAX_LENGTH);
        creatorLock.lock(actorId);
        if (memberRepository.countOwnedBy(actorId) >= Ledger.PER_OWNER_LIMIT) {
            throw new LedgerLimitReachedException();
        }
        return insert(actorId, name);
    }

    private LedgerSummary insert(UUID actorId, String name) {
        Ledger ledger = ledgerRepository.save(Ledger.of(name, Ledger.DEFAULT_TIMEZONE));
        memberRepository.save(LedgerMember.of(ledger.getId(), actorId, LedgerRole.OWNER));
        contentSeed.seed(ledger.getId());
        return new LedgerSummary(ledger.getId(), ledger.getName(), LedgerRole.OWNER, 1, null);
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
        return summary(ledger, role);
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

    /**
     * 장부에서 나가기(계약 3절 {@code POST /leave}, #615, F-812). 보기 전용을 포함한 구성원 전체가 부를 수 있다.
     * <ol>
     *   <li>장부 행을 FOR UPDATE로 잠근 뒤 내 역할을 읽는다(ADR 009 결정 6). 구성원이 아니면(장부가 없어도)
     *       {@link NotLedgerMemberException}.</li>
     *   <li>소유자면 {@link OwnerMustTransferException}(P-306). 소유권을 넘긴 뒤에 나간다.</li>
     *   <li>내 구성원 행을 잠근 뒤 이 장부 말고 살아 있는 장부가 없으면 {@link LastLedgerException}(P-307). 지난 구성원 기록과
     *       삭제된 장부(#614)는 세지 않는다.</li>
     * </ol>
     * 통과하면 구성원 행을 지우고 지난 구성원 기록을 {@link PastMemberReason#LEFT}로 쓴다. 내가 쓴 거래와 기록은 남는다.
     * 장부 행보다 먼저 내 사용자 행을 {@code FOR KEY SHARE}로 잠근다({@link WithdrawalStanding#lockForExit}, #751).
     */
    @Transactional
    public void leave(UUID actorId, UUID ledgerId) {
        // 잠금 순서: 사용자 행 → 장부 행. 영구 삭제와 같은 순서라 교착하지 않는다(ADR 009 결정 6).
        withdrawalStanding.lockForExit(actorId);
        ledgerRepository.lockForMemberChange(ledgerId).orElseThrow(NotLedgerMemberException::new);
        LedgerMember me = memberRepository.findByLedgerIdAndUserId(ledgerId, actorId)
                .orElseThrow(NotLedgerMemberException::new);
        if (me.getRole() == LedgerRole.OWNER) {
            throw new OwnerMustTransferException();
        }
        if (!hasOtherLiveLedger(actorId, ledgerId)) {
            throw new LastLedgerException();
        }
        end(me, PastMemberReason.LEFT);
    }

    /**
     * 구성원 내보내기(계약 3절 {@code DELETE /members/{userId}}, #615, F-812). 소유자만이다.
     * <ol>
     *   <li>장부 행을 잠근 뒤 내 역할을 읽는다. 구성원이 아니면 {@link NotLedgerMemberException}, 소유자가 아니면
     *       {@link NotLedgerOwnerException}. 그사이 소유권이 넘어갔으면 {@link NotLedgerOwnerException}이다.</li>
     *   <li>대상은 이 장부의 구성원에서만 찾는다. 없으면(다른 장부의 사용자, 이미 나간 사람이어도) {@link NotFoundException}.</li>
     *   <li>대상이 나 자신이면 {@link InvalidStateException}(409). 소유자는 나뿐이다.</li>
     * </ol>
     * 구성원 행을 지우고 지난 구성원 기록을 {@link PastMemberReason#REMOVED}와 지운 시각으로 쓴다. 그 시각 전에 만든 초대로는
     * 다시 들어올 수 없다(ADR 009 결정 6, 초대 참여 S8). 내보내도 열린 초대는 그대로다. 그 사람이 쓴 거래와 기록은 남는다.
     * 그 사람에게 살아 있는 장부가 남지 않으면 같은 트랜잭션에서 {@link #create}로 {@value Ledger#PERSONAL_LEDGER_NAME}를
     * 만들어 준다(F-831). 삭제된 장부(#614)는 남은 장부로 치지 않는다. 남은 장부 수는 대상의 구성원 행을 잠그고 세므로, 두
     * 장부에서 동시에 내보내도 한 번만 만든다.
     * 장부 행보다 먼저 대상의 사용자 행을 {@code FOR KEY SHARE}로 잠근다({@link WithdrawalStanding#lockForExit}, #751). 판정은
     * 그 뒤라 대상이 구성원인지와 상관없이 잠그지만, 영구 삭제만 잠시 기다리게 하고 응답은 바뀌지 않는다.
     */
    @Transactional
    public void remove(UUID actorId, UUID ledgerId, UUID userId) {
        // 잠금 순서: 사용자 행 → 장부 행. 영구 삭제와 같은 순서라 교착하지 않는다(ADR 009 결정 6).
        withdrawalStanding.lockForExit(userId);
        ledgerRepository.lockForMemberChange(ledgerId).orElseThrow(NotLedgerMemberException::new);
        requireOwnerRole(memberRepository.findByLedgerIdAndUserId(ledgerId, actorId)
                .orElseThrow(NotLedgerMemberException::new).getRole());
        LedgerMember target = memberRepository.findByLedgerIdAndUserId(ledgerId, userId)
                .orElseThrow(NotFoundException::new);
        if (target.getUserId().equals(actorId)) {
            throw new InvalidStateException("나 자신은 내보낼 수 없어요. 소유권을 넘긴 뒤에 나가 주세요.");
        }
        boolean lastLedger = !hasOtherLiveLedger(userId, ledgerId);
        end(target, PastMemberReason.REMOVED);
        if (lastLedger) {
            create(userId, Ledger.PERSONAL_LEDGER_NAME);
        }
    }

    /**
     * 소유권 넘기기(계약 3절 {@code POST /transfer-ownership}, #615, F-811). 소유자만이다.
     * <ol>
     *   <li>장부 행을 잠근 뒤 내 역할을 읽는다. 판정은 {@link #remove}와 같다.</li>
     *   <li>받는 사람: 비었으면 {@code userId} {@link FieldErrorCode#REQUIRED}, 이 장부의 구성원이 아니면(다른 장부의 사용자,
     *       이미 나간 사람이어도) {@code userId} {@link FieldErrorCode#NOT_FOUND}(400). 본문의 값이라 경로의 id와 달리 404가
     *       아니다.</li>
     *   <li>받는 사람이 편집 가능({@link LedgerRole#MEMBER})이 아니면 {@link InvalidStateException}(409). 나 자신과 보기 전용이
     *       여기 든다.</li>
     *   <li>받는 사람이 탈퇴 유예 중이면 {@link InvalidStateException}(409, #685). 다른 구성원이 있는 장부의 소유자는 영구
     *       삭제가 건너뛰므로, 넘기면 그 사람의 계정이 삭제 기한을 넘겨 남는다. 마지막 취소 가능일이 지났어도 영구 삭제 전이면
     *       유예 중이다.</li>
     *   <li>받는 사람이 소유한 장부가 {@value Ledger#PER_OWNER_LIMIT}개면 {@link LedgerLimitReachedException}(409, #753).
     *       세는 것은 {@link #createWithinLimit}과 같다. 넘기는 사람은 세지 않는다(넘기면 줄어든다).</li>
     * </ol>
     * 받는 사람의 사용자 행은 장부 행보다 먼저 {@code FOR NO KEY UPDATE}로 잠그고 유예를 읽는다({@link WithdrawalStanding}).
     * 탈퇴 신청은 같은 행을 잠근 뒤 다른 구성원이 있는 내 장부를 다시 세므로, 신청과 넘기기가 겹치면 뒤에 온 쪽이 앞의 커밋을
     * 기다렸다가 거절된다. 같은 사람에게 넘기는 다른 넘기기와 그 사람의 장부 만들기({@link #createWithinLimit})도 같은 행을 같은
     * 세기로 잠그므로, 뒤에 온 쪽이 앞의 커밋을 기다렸다가 다시 세어 상한을 넘지 않는다. 사용자 행을 먼저 잠그는 것은 사용자 행 →
     * 장부 행 순서로 잠그는 영구 삭제·장부 만들기와 교착하지 않기 위해서다(ADR 009 결정 6). 판정은 장부 행을 잠근 뒤 위 순서대로
     * 하므로, 구성원이 아닌 사람의 유예 여부와 장부 수는 응답에 드러나지 않는다.
     * 나를 편집 가능으로 내린 뒤 받는 사람을 소유자로 올린다. 소유자는 장부마다 하나라는 부분 고유 인덱스가 문장마다 확인되므로
     * 두 UPDATE 사이에 flush한다(ADR 009 결정 6). 그다음 같은 잠금과 트랜잭션 안에서 이 장부의 끝나지 않은 초대를 모두
     * {@link InviteEndReason#OWNERSHIP_TRANSFERRED}로 끝낸다(ADR 009 결정 7, #686). 앞 소유자가 만든 초대로 새 소유자가 모르는
     * 사람이 들어오지 않게 하려는 것이다. 끝내기는 앞의 변경을 flush한 뒤 영속성 컨텍스트를 비우므로 마지막에 둔다.
     */
    @Transactional
    public void transferOwnership(UUID actorId, UUID ledgerId, @Nullable UUID userId) {
        boolean heirWithdrawing = userId != null && withdrawalStanding.lockPending(userId);
        ledgerRepository.lockForMemberChange(ledgerId).orElseThrow(NotLedgerMemberException::new);
        LedgerMember me = memberRepository.findByLedgerIdAndUserId(ledgerId, actorId)
                .orElseThrow(NotLedgerMemberException::new);
        requireOwnerRole(me.getRole());
        if (userId == null) {
            throw new InvalidRequestException("userId", FieldErrorCode.REQUIRED, "넘겨받을 사람을 골라 주세요.");
        }
        LedgerMember heir = memberRepository.findByLedgerIdAndUserId(ledgerId, userId)
                .orElseThrow(() -> new InvalidRequestException("userId", FieldErrorCode.NOT_FOUND,
                        "이 장부의 구성원이 아니에요."));
        if (heir.getRole() != LedgerRole.MEMBER) {
            throw new InvalidStateException("편집 가능한 구성원에게만 넘길 수 있어요.");
        }
        if (heirWithdrawing) {
            throw new InvalidStateException("탈퇴를 신청한 구성원에게는 넘길 수 없어요.");
        }
        if (memberRepository.countOwnedBy(userId) >= Ledger.PER_OWNER_LIMIT) {
            throw new LedgerLimitReachedException();
        }
        me.changeRole(LedgerRole.MEMBER);
        memberRepository.flush();
        heir.changeRole(LedgerRole.OWNER);
        inviteService.endOpen(ledgerId, InviteEndReason.OWNERSHIP_TRANSFERRED);
    }

    /**
     * 장부 삭제(휴지통으로 보내기, 계약 3절 {@code DELETE} 장부 자신, #614, ADR 009 결정 4). 소유자만이고 30일 뒤
     * 영구 삭제된다({@link LedgerAutoPurge}).
     * <ol>
     *   <li>장부 행보다 먼저 구성원들의 사용자 행을 사용자 id 순으로 {@code FOR KEY SHARE}로 잠근다
     *       ({@link WithdrawalStanding#lockForExit}, #751, ADR 009 결정 6). 아래 F-831로 만드는 구성원 행의 외래 키 확인이
     *       같은 잠금을 잡는데, 장부 행 뒤에 처음 잡으면 영구 삭제(사용자 행 → 장부 행)와 교착한다. 목록은 잠그기 전에
     *       읽으므로 그사이 들어온 구성원은 잠그지 않지만, 그 사람에게는 다른 살아 있는 장부가 있어(P-307) 만들 일이 없다.</li>
     *   <li>장부 행을 잠근 뒤 내 역할을 읽는다. 판정은 {@link #remove}와 같다.</li>
     *   <li>이미 삭제된 장부면 {@link InvalidStateException}(409). 장부 경로는 인터셉터가 먼저 403
     *       {@code NO_LONGER_MEMBER}로 막으므로 그사이 다른 요청이 삭제한 경우다.</li>
     *   <li>구성원마다 사용자 id 순으로 구성원 행을 잠근다({@link LedgerMemberRepository#lockMembershipsOf}). 나가기·내보내기와
     *       같은 순서라 교착하지 않는다.</li>
     *   <li>이 장부 말고 내 살아 있는 장부가 없으면 {@link LastLedgerException}(P-307).</li>
     * </ol>
     * 통과하면 삭제 시각을 쓰고 구성원 행은 그대로 둔다(복구하면 그대로 돌아온다). 다른 살아 있는 장부가 없는 구성원에게는
     * 같은 트랜잭션에서 {@link #create}로 {@value Ledger#PERSONAL_LEDGER_NAME}를 만들어 준다(F-831). 마지막으로 같은
     * 잠금 안에서 이 장부의 끝나지 않은 초대를 모두 {@link InviteEndReason#LEDGER_DELETED}로 끝낸다(#686). 복구해도
     * 초대는 되살아나지 않는다.
     */
    @Transactional
    public void delete(UUID actorId, UUID ledgerId) {
        memberRepository.findUserIdsOfLedger(ledgerId).forEach(withdrawalStanding::lockForExit);
        ledgerRepository.lockForMemberChange(ledgerId).orElseThrow(NotLedgerMemberException::new);
        requireOwnerRole(memberRepository.findByLedgerIdAndUserId(ledgerId, actorId)
                .orElseThrow(NotLedgerMemberException::new).getRole());
        Ledger ledger = ledgerRepository.findById(ledgerId).orElseThrow(NotLedgerMemberException::new);
        if (ledger.getDeletedAt() != null) {
            throw new InvalidStateException("이미 삭제된 장부예요.");
        }
        List<UUID> stranded = new ArrayList<>();
        for (UUID userId : memberRepository.findUserIdsOfLedger(ledgerId)) {
            if (!hasOtherLiveLedger(userId, ledgerId)) {
                if (userId.equals(actorId)) {
                    throw new LastLedgerException();
                }
                stranded.add(userId);
            }
        }
        ledger.delete(Times.now());
        stranded.forEach(userId -> create(userId, Ledger.PERSONAL_LEDGER_NAME));
        inviteService.endOpen(ledgerId, InviteEndReason.LEDGER_DELETED);
    }

    /**
     * 삭제된 장부 복구(계약 3절 {@code POST /restore}, #614, ADR 009 결정 4). 소유자만이고 장부 경로 가운데 삭제된 장부에서도
     * 통과하는 하나다. 장부 행을 잠근 뒤 내 역할을 읽고(판정은 {@link #remove}와 같다), 삭제되지 않은 장부면
     * {@link InvalidStateException}(409)이다. 삭제 시각을 지우면 남겨 둔 구성원이 그대로 돌아온다. 삭제 때 끝난 초대와 F-831로
     * 생긴 {@value Ledger#PERSONAL_LEDGER_NAME}는 그대로 둔다.
     */
    @Transactional
    public LedgerSummary restore(UUID actorId, UUID ledgerId) {
        ledgerRepository.lockForMemberChange(ledgerId).orElseThrow(NotLedgerMemberException::new);
        requireOwnerRole(memberRepository.findByLedgerIdAndUserId(ledgerId, actorId)
                .orElseThrow(NotLedgerMemberException::new).getRole());
        Ledger ledger = ledgerRepository.findById(ledgerId).orElseThrow(NotLedgerMemberException::new);
        if (ledger.getDeletedAt() == null) {
            throw new InvalidStateException("삭제된 장부가 아니에요.");
        }
        ledger.restore();
        return summary(ledger, LedgerRole.OWNER);
    }

    /**
     * 그 사람에게 이 장부 말고 살아 있는 장부가 있는가(P-307, F-831). 그 사람의 구성원 행을 잠근 뒤 새 문장으로 센다
     * ({@link LedgerMemberRepository#countOtherLiveLedgers}). 서로 다른 장부에서 같은 사람을 동시에 빼거나 장부를 동시에
     * 삭제하면 뒤에 온 쪽이 앞의 커밋을 기다린 뒤 센다.
     */
    private boolean hasOtherLiveLedger(UUID userId, UUID ledgerId) {
        memberRepository.lockMembershipsOf(userId);
        return memberRepository.countOtherLiveLedgers(userId, ledgerId) > 0;
    }

    private LedgerSummary summary(Ledger ledger, LedgerRole role) {
        return new LedgerSummary(ledger.getId(), ledger.getName(), role,
                memberRepository.countByLedgerId(ledger.getId()), ledger.getDeletedAt());
    }

    /** 구성원 행을 지우고 지난 구성원 기록을 쓴다(ADR 009 결정 3). 지우기를 먼저 보내 기록과 같은 순서로 남긴다. */
    private void end(LedgerMember member, PastMemberReason reason) {
        memberRepository.delete(member);
        memberRepository.upsertPast(member.getLedgerId(), member.getUserId(), Times.now(), reason.name());
    }

    private static void requireOwnerRole(LedgerRole role) {
        if (role != LedgerRole.OWNER) {
            throw new NotLedgerOwnerException();
        }
    }
}
