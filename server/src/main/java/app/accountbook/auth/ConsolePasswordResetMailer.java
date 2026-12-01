package app.accountbook.auth;

import java.io.PrintStream;

/**
 * local 프로파일의 메일: 링크를 표준 출력에 찍는다(#503). 로컬 개발에서 메일 없이 재설정 화면을 열어 보게 한다. 받는 주소는
 * 찍지 않고, 링크는 로그가 아니라 표준 출력에만 쓴다. local이 아니면 빈이 되지 않는다(PasswordResetMailerTest).
 */
final class ConsolePasswordResetMailer implements PasswordResetMailer {

    private final PrintStream out;

    ConsolePasswordResetMailer() {
        this(System.out);
    }

    ConsolePasswordResetMailer(PrintStream out) {
        this.out = out;
    }

    @Override
    public void send(String address, String link) {
        out.println("[local] 비밀번호 재설정 링크: " + link);
    }
}
