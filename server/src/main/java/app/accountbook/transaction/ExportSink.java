package app.accountbook.transaction;

import java.io.IOException;
import java.time.LocalDate;

/**
 * 내보내기({@link TransactionExportQuery})가 읽는 거래를 받아 파일에 쓰는 곳(#354). 조회의 트랜잭션 안에서 불리고, 조회는 거래를
 * 모아 두지 않고 하나씩 넘긴다. 내보낼 거래가 없으면 아무것도 부르지 않는다. 여기서 던진 예외는 조회를 멈추고 그대로 나간다.
 */
public interface ExportSink {

    /**
     * 첫 거래 앞에 한 번 불린다. 본문 앞에 정할 것(파일 이름, 응답 헤더)을 여기서 정한다.
     *
     * @param first 내보낼 거래의 날짜 중 가장 이른 날
     * @param last  가장 늦은 날
     */
    void begin(LocalDate first, LocalDate last) throws IOException;

    /** 거래 하나. 오래된 것부터 온다(순서는 {@link TransactionExportQuery}). */
    void write(ExportedTransaction transaction) throws IOException;
}
