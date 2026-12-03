package app.accountbook.demo;

import static app.accountbook.transaction.TransactionType.EXPENSE;
import static app.accountbook.transaction.TransactionType.INCOME;

import app.accountbook.account.AccountType;
import app.accountbook.transaction.TransactionType;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;

/**
 * 데모 장부의 계좌 3개와 지난 두 달·이번 달 거래, 이벤트 2개(#349, #726, #780). 상호·은행·카드 이름은 모두 지어낸 것이고 금액은
 * 원 정수다(카드번호·계좌번호는 없다). 날짜는 실행한 날(장부 시간대의 오늘)로 정한다. 이번 달은 오늘까지만 넣는다. 급여({@link
 * Sample#pulled})만 이번 달에 늘 들게 오늘을 넘지 않는 날로 앞당기고, 월세·통신비·인터넷은 이번 달에도 그 날이 와야 든다. 그래서
 * 실행일이 언제든 이번 달에 급여가 있고, 지출은 급여보다 작으며 한 카테고리가 지출의 절반을 넘지 않는다. 카드 대금은 그 전의
 * 카드 지출보다 크지 않다(부채 계좌).
 */
final class DemoSamples {

    /** 계좌 하나. 기준일은 모두 {@link #openingDate}다. */
    record DemoAccount(String label, AccountType type, long openingBalance) {
    }

    static final DemoAccount CASH = new DemoAccount("지갑", AccountType.CASH, 50_000);
    static final DemoAccount BANK = new DemoAccount("새봄은행 생활통장", AccountType.BANK, 1_500_000);
    static final DemoAccount CARD = new DemoAccount("누리카드 신용", AccountType.CARD, 0);
    static final List<DemoAccount> ACCOUNTS = List.of(CASH, BANK, CARD);

    /** 오늘로부터 거슬러 올라가는 달 수. 2가 가장 오래된 달이다. */
    static final int MONTHS_BACK = 2;

    /**
     * 거래 하나. monthsAgo 0은 이번 달이다. text는 지출·수입의 가맹점(품목)이고 이체(카테고리 없음)의 메모다. pulled는 이번 달에
     * 오늘이 day 전이어도 오늘로 앞당겨 들어가는 거래(급여)다. day는 1~28이다.
     */
    record Sample(int monthsAgo, int day, TransactionType type, DemoAccount account, DemoAccount toAccount,
                  String category, long amount, String text, boolean pulled) {

        /** 그 달의 day일. 이번 달이면 오늘을 넘지 않는다. */
        LocalDate date(LocalDate today) {
            YearMonth month = YearMonth.from(today).minusMonths(monthsAgo);
            int lastDay = monthsAgo == 0 ? today.getDayOfMonth() : month.lengthOfMonth();
            return month.atDay(Math.min(day, lastDay));
        }

        /** 이번 달의 거래는 날이 오늘 이전인 것만(앞당기는 급여는 늘) 이 실행에 든다. */
        boolean isOn(LocalDate today) {
            return monthsAgo > 0 || pulled || day <= today.getDayOfMonth();
        }
    }

    /**
     * 이벤트 하나. 기간은 monthsAgo달의 startDay일 0시부터 endDay일 다음 날 0시 전까지다(끝 제외). 둘 다 지난 달이라 실행일과
     * 상관없이 과거다. 그 기간의 지출은 기간 규칙으로 이벤트에 속한다(E2).
     */
    record DemoEvent(String name, int monthsAgo, int startDay, int endDay) {

        LocalDate startDate(LocalDate today) {
            return YearMonth.from(today).minusMonths(monthsAgo).atDay(startDay);
        }

        /** 종료일(날짜). 종료 시각은 그 날의 24시, 곧 다음 날 0시다. */
        LocalDate endDate(LocalDate today) {
            return startDate(today).plusDays(endDay - startDay + 1L);
        }
    }

    static final List<DemoEvent> EVENTS = List.of(
            new DemoEvent("제주 가족여행", 2, 14, 16),
            new DemoEvent("부모님 생신 모임", 1, 22, 23));

    static final List<Sample> SAMPLES = List.of(
            // 두 달 전
            expense(2, 2, CARD, "식비", 18_640, "한솔마트 목동점 장보기"),
            expense(2, 3, CASH, "교통", 1_550, "버스"),
            expense(2, 3, CARD, "카페·간식", 4_830, "모과나무 커피 신정점"),
            expense(2, 5, CARD, "식비", 9_240, "진미김밥 신월점"),
            expense(2, 8, BANK, "주거·통신", 58_740, "누리모바일 통신요금"),
            expense(2, 8, CARD, "생활용품", 14_350, "한솔마트 목동점 세제·휴지"),
            expense(2, 9, CARD, "의료·건강", 6_730, "정다운약국 감기약"),
            income(2, 10, BANK, "급여", 3_187_420, "월급"),
            expense(2, 11, CARD, "식비", 27_430, "해든족발 포장"),
            expense(2, 12, BANK, "주거·통신", 27_390, "푸른망 인터넷"),
            expense(2, 12, CASH, "식비", 8_650, "시장 국밥"),
            expense(2, 13, CARD, "문화·여가", 13_490, "라온시네마 영화"),
            expense(2, 14, CARD, "교통", 87_340, "별빛항공 김포-제주"),
            expense(2, 14, CARD, "식비", 41_760, "돌담식당 제주점"),
            expense(2, 15, CARD, "문화·여가", 163_840, "바다숲 펜션 1박"),
            expense(2, 15, CARD, "교통", 52_930, "제주 렌터카"),
            expense(2, 15, CARD, "식비", 68_420, "푸른바당 횟집"),
            expense(2, 16, CARD, "카페·간식", 12_860, "귤나무 카페"),
            expense(2, 16, CARD, "쇼핑", 23_170, "제주 기념품 가게"),
            expense(2, 16, CARD, "식비", 15_730, "공항 푸드코트"),
            expense(2, 17, CARD, "쇼핑", 59_830, "새빛몰 운동화"),
            expense(2, 18, CASH, "경조사·선물", 50_000, "친구 결혼 축의금"),
            transfer(2, 19, BANK, CASH, 100_000, "현금 인출"),
            income(2, 21, BANK, "부수입", 37_850, "중고 거래 입금"),
            expense(2, 23, CASH, "교통", 1_550, "지하철"),
            expense(2, 24, CARD, "식비", 12_270, "진미김밥 신월점"),
            expense(2, 25, BANK, "주거·통신", 600_000, "월세"),
            expense(2, 26, CARD, "의료·건강", 21_840, "서린치과 검진"),
            expense(2, 28, CARD, "식비", 31_650, "한솔마트 목동점"),
            // 지난달
            expense(1, 2, CARD, "식비", 21_380, "한솔마트 목동점 장보기"),
            expense(1, 3, CASH, "교통", 1_550, "버스"),
            expense(1, 4, CARD, "카페·간식", 5_130, "모과나무 커피 신정점"),
            expense(1, 5, CARD, "식비", 8_960, "진미김밥 신월점"),
            expense(1, 6, CARD, "쇼핑", 17_640, "새빛몰 생활소품"),
            expense(1, 8, BANK, "주거·통신", 58_740, "누리모바일 통신요금"),
            expense(1, 9, CARD, "의료·건강", 4_370, "정다운약국"),
            income(1, 10, BANK, "급여", 3_187_420, "월급"),
            expense(1, 11, CARD, "식비", 33_920, "해든족발 포장"),
            expense(1, 12, BANK, "주거·통신", 27_390, "푸른망 인터넷"),
            expense(1, 13, CARD, "문화·여가", 26_980, "라온시네마 영화 2매"),
            expense(1, 14, CARD, "교통", 9_840, "택시"),
            expense(1, 15, CASH, "식비", 8_650, "시장 국밥"),
            expense(1, 16, CARD, "생활용품", 14_350, "한솔마트 목동점 세제·휴지"),
            expense(1, 17, CARD, "교육", 18_720, "책마루서점 문제집"),
            expense(1, 18, CARD, "카페·간식", 6_310, "푸른잎 베이커리"),
            expense(1, 19, CARD, "식비", 12_470, "민들레 국수"),
            transfer(1, 20, BANK, CARD, 648_310, "카드 대금"),
            expense(1, 21, CARD, "식비", 9_830, "진미김밥 신월점"),
            expense(1, 22, CARD, "식비", 112_630, "별빛갈비 목동점"),
            expense(1, 22, CARD, "경조사·선물", 38_420, "꽃담 꽃집"),
            expense(1, 23, CARD, "쇼핑", 54_760, "새빛몰 선물 세트"),
            expense(1, 23, CARD, "카페·간식", 14_980, "모과나무 커피 신정점"),
            income(1, 25, BANK, "부수입", 64_370, "중고 거래 입금"),
            expense(1, 25, BANK, "주거·통신", 600_000, "월세"),
            expense(1, 26, CARD, "식비", 47_210, "한솔마트 목동점"),
            expense(1, 27, CASH, "교통", 1_550, "지하철"),
            expense(1, 28, CARD, "의료·건강", 14_970, "서린치과 스케일링"),
            transfer(1, 28, BANK, CASH, 100_000, "현금 인출"),
            // 이번 달(오늘까지). 1일에 세 카테고리가 있고, 고정 지출이 드는 8·12·25일에도 주거·통신이 절반을 넘지 않는다.
            expense(0, 1, CARD, "식비", 9_460, "진미김밥 신월점"),
            expense(0, 1, CARD, "카페·간식", 4_920, "모과나무 커피 신정점"),
            expense(0, 1, CARD, "생활용품", 7_890, "다온문구 노트·펜"),
            expense(0, 2, CASH, "교통", 1_550, "버스"),
            expense(0, 2, CARD, "문화·여가", 13_490, "라온시네마 영화"),
            expense(0, 3, CARD, "식비", 19_870, "한솔마트 목동점 장보기"),
            expense(0, 3, CARD, "의료·건강", 5_860, "정다운약국"),
            expense(0, 5, CARD, "쇼핑", 17_640, "새빛몰 생활소품"),
            expense(0, 6, CARD, "교통", 9_840, "택시"),
            expense(0, 8, BANK, "주거·통신", 58_740, "누리모바일 통신요금"),
            expense(0, 9, CARD, "식비", 28_960, "해든족발 포장"),
            pulledIncome(0, 10, BANK, "급여", 3_187_420, "월급"),
            expense(0, 12, BANK, "주거·통신", 27_390, "푸른망 인터넷"),
            expense(0, 12, CARD, "카페·간식", 5_870, "푸른잎 베이커리"),
            expense(0, 13, CARD, "쇼핑", 159_430, "새빛몰 겨울 외투"),
            expense(0, 14, CARD, "식비", 47_210, "한솔마트 목동점"),
            expense(0, 15, CASH, "경조사·선물", 100_000, "직장 동료 결혼 축의금"),
            expense(0, 16, CARD, "교육", 18_720, "책마루서점 문제집"),
            expense(0, 17, CARD, "식비", 86_740, "별빛갈비 목동점 가족 외식"),
            expense(0, 19, CARD, "문화·여가", 66_480, "온빛아트홀 연극 2매"),
            transfer(0, 20, BANK, CARD, 441_560, "카드 대금"),
            expense(0, 20, CARD, "의료·건강", 38_460, "서린치과 진료"),
            expense(0, 21, CARD, "식비", 12_470, "민들레 국수"),
            expense(0, 22, CARD, "생활용품", 14_350, "한솔마트 목동점 세제·휴지"),
            expense(0, 23, CARD, "쇼핑", 54_760, "새빛몰 선물 세트"),
            expense(0, 24, CARD, "식비", 31_650, "한솔마트 목동점"),
            expense(0, 25, BANK, "주거·통신", 600_000, "월세"));

    private DemoSamples() {
    }

    /** 이 실행(오늘)에 넣는 거래. 이번 달은 오늘까지다. */
    static List<Sample> on(LocalDate today) {
        return SAMPLES.stream().filter(sample -> sample.isOn(today)).toList();
    }

    /** 계좌의 기준일: {@value #MONTHS_BACK}달 전 달의 1일. 모든 거래가 이날부터다. */
    static LocalDate openingDate(LocalDate today) {
        return YearMonth.from(today).minusMonths(MONTHS_BACK).atDay(1);
    }

    private static Sample expense(int monthsAgo, int day, DemoAccount account, String category, long amount,
                                  String payee) {
        return new Sample(monthsAgo, day, EXPENSE, account, null, category, amount, payee, false);
    }

    private static Sample income(int monthsAgo, int day, DemoAccount account, String category, long amount,
                                 String source) {
        return new Sample(monthsAgo, day, INCOME, account, null, category, amount, source, false);
    }

    private static Sample pulledIncome(int monthsAgo, int day, DemoAccount account, String category, long amount,
                                       String source) {
        return new Sample(monthsAgo, day, INCOME, account, null, category, amount, source, true);
    }

    private static Sample transfer(int monthsAgo, int day, DemoAccount from, DemoAccount to, long amount,
                                   String memo) {
        return new Sample(monthsAgo, day, TransactionType.TRANSFER, from, to, null, amount, memo, false);
    }
}
