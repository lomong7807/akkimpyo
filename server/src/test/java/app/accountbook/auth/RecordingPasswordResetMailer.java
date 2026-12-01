package app.accountbook.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.function.Predicate;

/**
 * 테스트용 메일: 보낸 메일을 메모리에 모은다(#503). 보내는 스레드의 이름도 적는다. {@link #hold}하면 {@link #release}할 때까지
 * 보내기를 붙잡아, 메일이 요청의 응답을 붙잡지 않는지 본다. {@link #failWith}하면 받은 것을 적은 뒤 예외를 던진다.
 */
final class RecordingPasswordResetMailer implements PasswordResetMailer {

    private static final Duration WAIT = Duration.ofSeconds(10);

    private final List<Sent> sent = new CopyOnWriteArrayList<>();
    private final CountDownLatch started = new CountDownLatch(1);
    private volatile CountDownLatch gate;
    private volatile RuntimeException failure;

    @Override
    public void send(String address, String link) {
        started.countDown();
        CountDownLatch waiting = gate;
        if (waiting != null) {
            try {
                assertThat(waiting.await(WAIT.toSeconds(), TimeUnit.SECONDS)).as("보내기를 풀어 주지 않았다").isTrue();
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException(e);
            }
        }
        sent.add(new Sent(address, link, Thread.currentThread().getName()));
        if (failure != null) {
            throw failure;
        }
    }

    /** 다음 보내기부터 {@link #release}까지 붙잡는다. */
    void hold() {
        gate = new CountDownLatch(1);
    }

    void release() {
        gate.countDown();
    }

    /** 보내기가 시작될 때까지 기다린다(붙잡혀 있어도 시작은 한 것이다). */
    void awaitStarted() throws InterruptedException {
        assertThat(started.await(WAIT.toSeconds(), TimeUnit.SECONDS)).as("메일을 보내기 시작하지 않았다").isTrue();
    }

    void failWith(RuntimeException exception) {
        failure = exception;
    }

    /** 모은 메일이 조건을 만족할 때까지 기다린 뒤 그 목록. */
    List<Sent> await(Predicate<List<Sent>> condition) throws InterruptedException {
        Instant deadline = Instant.now().plus(WAIT);
        while (!condition.test(List.copyOf(sent))) {
            assertThat(Instant.now()).as("기다린 메일이 오지 않았다: " + sent).isBefore(deadline);
            Thread.sleep(20);
        }
        return List.copyOf(sent);
    }

    /** 메일이 count통이 될 때까지 기다린 뒤 그 목록. */
    List<Sent> awaitCount(int count) throws InterruptedException {
        return await(list -> list.size() >= count);
    }

    /** 보낸 메일 한 통: 받는 주소, 링크, 보낸 스레드. */
    record Sent(String address, String link, String thread) {

        /** 링크의 # 뒤 token= 다음 값. */
        String token() {
            return link.substring(link.indexOf("#token=") + "#token=".length());
        }
    }
}
