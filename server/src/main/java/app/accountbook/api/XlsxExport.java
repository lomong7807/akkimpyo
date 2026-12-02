package app.accountbook.api;

import java.io.IOException;
import java.io.OutputStream;
import java.util.List;
import org.dhatim.fastexcel.Workbook;
import org.dhatim.fastexcel.Worksheet;

/**
 * 내보내기 행을 엑셀(xlsx, 시트 하나)로 쓴다(#57). 스프링 MVC를 모르고 행과 출력만 받는다. 첫 행은 머리이고 열은 CSV와 같다.
 * 날짜는 날짜 칸({@code yyyy-mm-dd}), 금액과 거래 번호는 숫자 칸이고 나머지는 모두 글자 칸이다. 빈 칸은 쓰지 않는다.
 *
 * <p>행을 모아 두지 않는다(#354): 글자는 공유 문자열 표가 아니라 칸 안에(inline) 쓰고, {@value #FLUSH_ROWS}행마다 쓴 행을
 * 출력으로 내보낸다. 공유 문자열 표는 파일을 다 쓸 때까지 모든 글자를 메모리에 둔다.
 *
 * <p>수식 주입 막기: 가맹점, 메모, 이름은 늘 글자 칸으로 쓰고 수식 칸은 하나도 쓰지 않는다. 글자 칸은 {@code =}로 시작해도
 * 엑셀이 계산하지 않으므로 CSV의 작은따옴표는 붙이지 않는다(원래 글자 그대로).
 */
final class XlsxExport implements ExportRequest.FileWriter {

    /** 이만큼 행을 쓸 때마다 시트의 행을 출력으로 내보낸다. 내보낸 행은 메모리에서 빠진다. */
    static final int FLUSH_ROWS = 1000;

    private static final String SHEET = "거래";
    private static final String DATE_FORMAT = "yyyy-mm-dd";
    private static final int DATE = ExportRow.HEADER.indexOf("날짜");
    private static final int AMOUNT = ExportRow.HEADER.indexOf("금액");
    private static final int NUMBER = ExportRow.HEADER.indexOf("거래 번호");

    private final Workbook workbook;
    private final Worksheet sheet;
    /** 마지막으로 쓴 행. 0은 머리다. */
    private int at;

    private XlsxExport(Workbook workbook, Worksheet sheet) {
        this.workbook = workbook;
        this.sheet = sheet;
    }

    /** 머리를 쓰고 행을 받을 파일을 연다. */
    static XlsxExport open(OutputStream out) {
        Workbook workbook = new Workbook(out, "akkimpyo", "1.0");
        Worksheet sheet = workbook.newWorksheet(SHEET);
        for (int column = 0; column < ExportRow.HEADER.size(); column++) {
            sheet.inlineString(0, column, ExportRow.HEADER.get(column));
        }
        return new XlsxExport(workbook, sheet);
    }

    /** 행을 한 번에 쓴다. */
    static void write(List<ExportRow> rows, OutputStream out) throws IOException {
        XlsxExport file = open(out);
        for (ExportRow row : rows) {
            file.write(row);
        }
        file.finish();
    }

    @Override
    public void write(ExportRow row) throws IOException {
        at++;
        List<String> cells = row.cells();
        for (int column = 0; column < cells.size(); column++) {
            if (column == DATE) {
                sheet.value(at, column, row.date());
                sheet.style(at, column).format(DATE_FORMAT).set();
            } else if (column == AMOUNT) {
                sheet.value(at, column, row.amount());
            } else if (column == NUMBER) {
                sheet.value(at, column, row.number());
            } else if (cells.get(column) != null) {
                sheet.inlineString(at, column, cells.get(column));
            }
        }
        if (at % FLUSH_ROWS == 0) {
            sheet.flush();
        }
    }

    @Override
    public void finish() throws IOException {
        workbook.finish();
    }
}
