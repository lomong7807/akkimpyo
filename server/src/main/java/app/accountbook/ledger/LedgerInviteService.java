package app.accountbook.ledger;

import app.accountbook.common.FieldErrorCode;
import app.accountbook.common.InvalidRequestException;
import app.accountbook.common.InvalidStateException;
import app.accountbook.common.InviteNotUsableException;
import app.accountbook.common.MemberLimitReachedException;
import app.accountbook.common.NotFoundException;
import app.accountbook.common.NotLedgerMemberException;
import app.accountbook.common.NotLedgerOwnerException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.random.RandomGenerator;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 초대 만들기·목록·취소(계약 3절 {@code GET}·{@code POST /invites}, {@code POST /invites/{inviteId}/cancel}, #616,
 * ADR 009 결정 7). 셋 다 소유자만이다. 초대 보기와 참여(계약 2절 {@code lookup}·{@code accept}, #617)는 장부 경로 밖이고
 * 토큰이나 코드로 장부를 고른다. 토큰과 코드는 평문으로 저장하고 돌려주지만 로그와 예외 문구에는 싣지 않는다.
 * 소유자가 아닌 구성원과 지난 구성원의 빠른 거절은 장부 경로의 인터셉터가 하고, 여기의 판정이 기준이다.
 */
@Service
public class LedgerInviteService {

    /** 만료까지의 날(계약 3절). 하루는 24시간이고 장부 시간대와 무관하다(DB의 {@code ck_ledger_invite_expiry}). */
    static final Set<Integer> EXPIRES_IN_DAYS = Set.of(1, 7, 30);
    /** 코드의 글자(영문 대문자와 숫자, ADR 009 결정 7). DB의 {@code ck_ledger_invite_code_format}과 같다. */
    static final String CODE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    static final int CODE_LENGTH = 8;
    /** 토큰의 무작위 바이트(256비트, 128비트 이상). base64url로 43자다(DB의 {@code ck_ledger_invite_token_format}). */
    static final int TOKEN_BYTES = 32;
    /** 겹치지 않는 코드를 뽑는 횟수. 코드가 36^8개라 겹침은 드물다. 모두 겹치면 만들지 않고 실패한다. */
    static final int CODE_ATTEMPTS = 5;

    private static final Logger log = LoggerFactory.getLogger(LedgerInviteService.class);

    private final LedgerRepository ledgerRepository;
    private final LedgerMemberRepository memberRepository;
    private final LedgerInviteRepository inviteRepository;
    private final InviterNames inviterNames;
    private final Clock clock;
    private final RandomGenerator random;

    @Autowired
    LedgerInviteService(LedgerRepository ledgerRepository, LedgerMemberRepository memberRepository,
                        LedgerInviteRepository inviteRepository, InviterNames inviterNames, Clock clock) {
        this(ledgerRepository, memberRepository, inviteRepository, inviterNames, clock, new SecureRandom());
    }

    /** 테스트가 코드의 겹침을 만들려고 무작위를 바꿔 넣는다. 운영은 {@link SecureRandom}이다. */
    LedgerInviteService(LedgerRepository ledgerRepository, LedgerMemberRepository memberRepository,
                        LedgerInviteRepository inviteRepository, InviterNames inviterNames, Clock clock,
                        RandomGenerator random) {
        this.ledgerRepository = ledgerRepository;
        this.memberRepository = memberRepository;
        this.inviteRepository = inviteRepository;
        this.inviterNames = inviterNames;
        this.clock = clock;
        this.random = random;
    }

    /**
     * 쓸 수 있는 초대(끝나지 않음, 멈추지 않음, 만료 전)만 만료가 가까운 순으로 준다. 정원과 무관하다. 구성원이 아니면(장부가
     * 없어도) {@link NotLedgerMemberException}, 소유자가 아니면 {@link NotLedgerOwnerException}이다.
     */
    @Transactional(readOnly = true)
    public List<LedgerInvite> list(UUID actorId, UUID ledgerId) {
        requireOwner(actorId, ledgerId);
        return inviteRepository.findUsable(ledgerId, now());
    }

    /**
     * 초대 하나를 만든다. 판정 순서:
     * <ol>
     *   <li>장부 행을 FOR UPDATE로 잠근 뒤 내 역할을 읽는다(ADR 009 결정 6). 소유권 넘기기(S6)가 같은 잠금 안에서 초대를 끝내므로
     *       넘어간 뒤의 앞 소유자는 만들지 못한다. 구성원이 아니면(장부가 없어도) {@link NotLedgerMemberException}, 소유자가
     *       아니면 {@link NotLedgerOwnerException}.</li>
     *   <li>값: 권한은 {@code MEMBER}·{@code VIEWER}, 만료는 1·7·30일. 틀린 것을 모두 {@link InvalidRequestException}으로.</li>
     *   <li>구성원이 정원(20명)이면 {@link MemberLimitReachedException}(409).</li>
     * </ol>
     * 만료는 만든 시각 + 날 수 × 24시간이다. 같은 요청이 두 번 오면 초대가 둘 생긴다(계약에 재전송 구분이 없다).
     */
    @Transactional
    public LedgerInvite create(UUID actorId, UUID ledgerId, @Nullable LedgerRole role,
                               @Nullable Integer expiresInDays) {
        lockAndRequireOwner(actorId, ledgerId);
        List<InvalidRequestException> errors = new ArrayList<>();
        if (role == null) {
            errors.add(new InvalidRequestException("role", FieldErrorCode.REQUIRED, "권한을 골라 주세요."));
        } else if (role == LedgerRole.OWNER) {
            errors.add(new InvalidRequestException("role", FieldErrorCode.NOT_ALLOWED, "소유자로는 초대할 수 없어요."));
        }
        if (expiresInDays == null) {
            errors.add(new InvalidRequestException("expiresInDays", FieldErrorCode.REQUIRED, "만료 기간을 골라 주세요."));
        } else if (!EXPIRES_IN_DAYS.contains(expiresInDays)) {
            errors.add(new InvalidRequestException("expiresInDays", FieldErrorCode.NOT_ALLOWED,
                    "만료 기간은 1일, 7일, 30일 가운데 하나예요."));
        }
        if (!errors.isEmpty()) {
            throw InvalidRequestException.ofAll(errors);
        }
        if (memberRepository.countByLedgerId(ledgerId) >= LedgerMember.LIMIT) {
            throw new MemberLimitReachedException();
        }
        Instant now = now();
        LedgerInvite invite = inviteRepository.save(new LedgerInvite(ledgerId, role, token(), unusedCode(), actorId, now,
                now.plus(Duration.ofDays(expiresInDays))));
        log.info("초대 만듦: 장부 {}, 초대 {}, {}, {}일", ledgerId, invite.getId(), role, expiresInDays);
        return invite;
    }

    /**
     * 초대를 취소한다. 장부 행을 잠그고 소유자인지 본 뒤({@link #create}와 같다) 초대를 이 장부 안에서만 찾는다. 없으면(다른
     * 장부의 초대여도) {@link NotFoundException}. 이미 쓸 수 없으면(끝남, 멈춤, 만료) {@link InvalidStateException}(409)이고
     * 그대로다.
     */
    @Transactional
    public void cancel(UUID actorId, UUID ledgerId, UUID inviteId) {
        lockAndRequireOwner(actorId, ledgerId);
        LedgerInvite invite = inviteRepository.findByIdAndLedgerId(inviteId, ledgerId)
                .orElseThrow(NotFoundException::new);
        Instant now = now();
        if (!invite.usableAt(now)) {
            throw new InvalidStateException("이미 쓸 수 없는 초대예요.");
        }
        invite.cancel(now);
        log.info("초대 취소: 장부 {}, 초대 {}", ledgerId, inviteId);
    }

    /**
     * 그 장부의 끝나지 않은 초대를 모두 {@code reason}으로 끝내고 끝낸 수를 준다. 소유권 넘기기(S6, #615)와 장부 삭제(S5, #614)가
     * 장부 행을 잠근 같은 트랜잭션에서 부른다. 권한을 확인하지 않는다. 취소({@link InviteEndReason#CANCELED})는 {@link #cancel}이다.
     */
    int endOpen(UUID ledgerId, InviteEndReason reason) {
        if (reason == InviteEndReason.CANCELED) {
            throw new IllegalArgumentException("cancel one invite with cancel()");
        }
        return inviteRepository.endOpen(ledgerId, reason.name(), now());
    }

    /**
     * 로그인 없이 링크 토큰으로 초대를 본다(계약 2절 {@code lookup}, #617). 누구인지 몰라 ADR 009 결정 7의 2·3번(이미 구성원,
     * 내보내진 사람)을 보지 않는다. 그 밖은 {@link #lookup}과 같다. 찾지 못하면 {@link NotFoundException}이다(추측 실패로
     * 세는 것은 auth의 몫이다).
     */
    @Transactional(readOnly = true)
    public InvitePreview lookupAnonymous(String token) {
        LedgerInvite invite = inviteRepository.findByToken(token).orElseThrow(NotFoundException::new);
        return preview(invite, null);
    }

    /**
     * 로그인한 사람이 토큰이나 코드로 초대를 본다(계약 2절 {@code lookup}, #617). 찾지 못하면 {@link NotFoundException}이다.
     * 상태는 ADR 009 결정 7의 표의 순서로 처음 맞는 것이다:
     * <ol>
     *   <li>장부가 삭제됨(장부를 고르는 문장이 {@code deleted_at IS NULL}로 고르지 못함) → {@link InviteStatus#UNUSABLE}</li>
     *   <li>이미 구성원 → {@link InviteStatus#ALREADY_MEMBER}(장부 id만 준다)</li>
     *   <li>내보내진 사람이고 초대를 내보낸 시각과 같거나 먼저 만듦 → {@link InviteStatus#UNUSABLE}</li>
     *   <li>멈춤이거나 취소 아닌 이유로 끝남 → {@link InviteStatus#UNUSABLE}</li>
     *   <li>취소됨 → {@link InviteStatus#CANCELED}, 만료 → {@link InviteStatus#EXPIRED}</li>
     *   <li>정원 20명 → {@link InviteStatus#FULL}, 그 밖 → {@link InviteStatus#USABLE}</li>
     * </ol>
     * 찾은 초대는 상태와 무관하게 추측 실패가 아니다. 아무것도 바꾸지 않는다.
     */
    @Transactional(readOnly = true)
    public InvitePreview lookup(UUID actorId, InviteKey key) {
        LedgerInvite invite = find(key).orElseThrow(NotFoundException::new);
        return preview(invite, actorId);
    }

    /**
     * 초대로 장부에 들어간다(계약 2절 {@code accept}, #617, ADR 009 결정 7). 찾지 못하면 {@link NotFoundException}이다.
     * 초대의 장부 행을 FOR UPDATE로 잠근 뒤(내보내기, 취소, 소유권 이전, 삭제와 같은 잠금) 초대와 지난 구성원 기록을 새
     * 문장으로 읽어 {@link #lookup}과 같은 순서로 다시 판정한다.
     * <ul>
     *   <li>이미 구성원이면 바꾸지 않고 지금 권한과 {@code alreadyMember=true}를 준다(보기 전용이 편집 초대로 올리지 못한다).</li>
     *   <li>{@link InviteStatus#UNUSABLE}·{@link InviteStatus#CANCELED}·{@link InviteStatus#EXPIRED}는
     *       {@link InviteNotUsableException}, 정원은 {@link MemberLimitReachedException}이고 아무것도 바꾸지 않는다.</li>
     *   <li>쓸 수 있으면 초대의 권한으로 구성원 행을 넣고 {@code joined_count}를 올린다. 지난 구성원 기록은 지우지 않는다
     *       (ADR 009 결정 3).</li>
     * </ul>
     */
    @Transactional
    public InviteAcceptance accept(UUID actorId, InviteKey key) {
        UUID ledgerId = (key.isToken() ? inviteRepository.findLedgerIdByToken(key.token())
                : inviteRepository.findLedgerIdByCode(key.code())).orElseThrow(NotFoundException::new);
        boolean live = ledgerRepository.lockLiveForMemberChange(ledgerId).isPresent();
        LedgerInvite invite = find(key).orElseThrow(NotFoundException::new);
        Instant now = now();
        InviteStatus status = live ? statusFor(invite, actorId, now) : InviteStatus.UNUSABLE;
        switch (status) {
            case ALREADY_MEMBER -> {
                LedgerRole role = memberRepository.findByLedgerIdAndUserId(ledgerId, actorId)
                        .map(LedgerMember::getRole).orElseThrow();
                log.info("초대 참여: 이미 구성원, 장부 {}, 초대 {}", ledgerId, invite.getId());
                return new InviteAcceptance(ledgerId, role, true);
            }
            case UNUSABLE -> throw new InviteNotUsableException(InviteNotUsableException.Reason.UNUSABLE);
            case CANCELED -> throw new InviteNotUsableException(InviteNotUsableException.Reason.CANCELED);
            case EXPIRED -> throw new InviteNotUsableException(InviteNotUsableException.Reason.EXPIRED);
            case FULL -> throw new MemberLimitReachedException();
            case USABLE -> {
                memberRepository.save(LedgerMember.of(ledgerId, actorId, invite.getRole()));
                invite.joined();
                log.info("초대 참여: 장부 {}, 초대 {}, {}", ledgerId, invite.getId(), invite.getRole());
                return new InviteAcceptance(ledgerId, invite.getRole(), false);
            }
            default -> throw new IllegalStateException("unknown invite status " + status);
        }
    }

    private Optional<LedgerInvite> find(InviteKey key) {
        return key.isToken() ? inviteRepository.findByToken(key.token()) : inviteRepository.findByCode(key.code());
    }

    /** {@code actorId}가 null이면 로그인 없는 보기다. 장부 이름은 삭제되지 않은 장부에서만 읽는다(1번). */
    private InvitePreview preview(LedgerInvite invite, @Nullable UUID actorId) {
        Optional<String> ledgerName = ledgerRepository.findLiveName(invite.getLedgerId());
        if (ledgerName.isEmpty()) {
            return InvitePreview.only(InviteStatus.UNUSABLE);
        }
        InviteStatus status = statusFor(invite, actorId, now());
        return switch (status) {
            case ALREADY_MEMBER -> InvitePreview.alreadyMember(invite.getLedgerId());
            case USABLE -> inviterNames.displayName(invite.getCreatedBy())
                    .map(name -> InvitePreview.usable(ledgerName.get(), name, invite.getRole()))
                    // 판정과 이름 읽기 사이에 초대한 사람이 영구 삭제됐다(그 초대도 같이 지워진다).
                    .orElseGet(() -> InvitePreview.only(InviteStatus.UNUSABLE));
            default -> InvitePreview.only(status);
        };
    }

    /**
     * 장부가 살아 있을 때의 ADR 009 결정 7의 2~8번. 내보낸 시각과 만든 시각은 둘 다 같은 시계({@link Clock})에서 마이크로초로
     * 자른 값을 DB에서 읽은 것이라 같은 정밀도로 견준다. 같은 시각이면 막는다.
     */
    private InviteStatus statusFor(LedgerInvite invite, @Nullable UUID actorId, Instant now) {
        UUID ledgerId = invite.getLedgerId();
        if (actorId != null) {
            if (memberRepository.existsByLedgerIdAndUserId(ledgerId, actorId)) {
                return InviteStatus.ALREADY_MEMBER;
            }
            Optional<Instant> removedAt = memberRepository.findRemovedAt(ledgerId, actorId);
            if (removedAt.isPresent() && !invite.getCreatedAt().isAfter(removedAt.get())) {
                return InviteStatus.UNUSABLE;
            }
        }
        InviteStatus status = invite.statusAt(now);
        if (status == InviteStatus.USABLE && memberRepository.countByLedgerId(ledgerId) >= LedgerMember.LIMIT) {
            return InviteStatus.FULL;
        }
        return status;
    }

    private void lockAndRequireOwner(UUID actorId, UUID ledgerId) {
        ledgerRepository.lockForMemberChange(ledgerId).orElseThrow(NotLedgerMemberException::new);
        requireOwner(actorId, ledgerId);
    }

    private void requireOwner(UUID actorId, UUID ledgerId) {
        LedgerRole role = memberRepository.findByLedgerIdAndUserId(ledgerId, actorId).map(LedgerMember::getRole)
                .orElseThrow(NotLedgerMemberException::new);
        if (role != LedgerRole.OWNER) {
            throw new NotLedgerOwnerException();
        }
    }

    /** DB(TIMESTAMPTZ)의 정밀도로 자른 지금. 만든 시각이 저장 값과 같아야 S8의 내보낸 시각 견주기가 맞는다. */
    private Instant now() {
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }

    private String token() {
        byte[] bytes = new byte[TOKEN_BYTES];
        random.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    /** 끝난 초대까지 모든 행의 코드와 겹치지 않는 코드. 겹치면 다시 뽑는다(ADR 009 결정 7). 실패 문구에 코드를 넣지 않는다. */
    private String unusedCode() {
        for (int attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
            StringBuilder code = new StringBuilder(CODE_LENGTH);
            for (int i = 0; i < CODE_LENGTH; i++) {
                code.append(CODE_ALPHABET.charAt(random.nextInt(CODE_ALPHABET.length())));
            }
            if (!inviteRepository.existsByCode(code.toString())) {
                return code.toString();
            }
        }
        throw new IllegalStateException("could not draw an unused invite code");
    }
}
