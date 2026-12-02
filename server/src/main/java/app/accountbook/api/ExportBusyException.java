package app.accountbook.api;

/** 동시에 도는 내보내기가 서버 전체 상한({@link ExportLimit})에 차 있다. 아무것도 읽거나 쓰지 않았다. */
class ExportBusyException extends RuntimeException {

    ExportBusyException() {
        super("지금 내보내는 파일이 많습니다. 잠시 뒤 다시 시도해 주세요.");
    }
}
