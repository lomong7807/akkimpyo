package app.accountbook.auth;

import java.util.concurrent.atomic.AtomicLong;

/**
 * local이 아닌 프로파일(운영 포함)의 메일: 아무것도 보내거나 찍지 않고 센다(#503). 실제 메일 발송을 정할 때까지 운영에서 링크가
 * 어디에도 남지 않게 한다.
 */
final class CountingPasswordResetMailer implements PasswordResetMailer {

    private final AtomicLong sent = new AtomicLong();

    @Override
    public void send(String address, String link) {
        sent.incrementAndGet();
    }

    /** 받은 보내기 요청의 수. */
    long sent() {
        return sent.get();
    }
}
