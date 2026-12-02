package app.accountbook.api;

import java.util.concurrent.Semaphore;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.stereotype.Component;

/**
 * 서버 전체에서 동시에 도는 내보내기의 상한(#354). 내보내기 하나는 파일을 다 쓸 때까지 DB 연결 하나와 요청 스레드 하나를 잡고,
 * 메모리는 행 수와 무관하지만 0은 아니다. 자리가 없으면 기다리지 않고 바로 {@link ExportBusyException}(429)이다.
 */
@Component
@EnableConfigurationProperties(ExportLimit.Properties.class)
class ExportLimit {

    /** 429에 붙이는 다시 보내 볼 시간(초). */
    static final String RETRY_AFTER = "5";

    private final Semaphore permits;

    ExportLimit(Properties properties) {
        this.permits = new Semaphore(properties.maxConcurrent());
    }

    /** 자리를 얻는다. 닫으면 돌려준다. */
    Permit acquire() {
        if (!permits.tryAcquire()) {
            throw new ExportBusyException();
        }
        return permits::release;
    }

    /** 얻은 자리. 한 번만 닫는다. */
    interface Permit extends AutoCloseable {
        @Override
        void close();
    }

    /**
     * 잘못된 값이면 서버가 뜨지 않는다. 올리면 DB 연결 수와 서버 메모리 상한(#52)도 같이 본다.
     *
     * @param maxConcurrent 서버 전체에서 동시에 도는 내보내기 수. 1 이상
     */
    @ConfigurationProperties("accountbook.export")
    record Properties(@DefaultValue("2") int maxConcurrent) {

        Properties {
            if (maxConcurrent < 1) {
                throw new IllegalArgumentException("accountbook.export.max-concurrent는 1 이상이어야 합니다: " + maxConcurrent);
            }
        }
    }
}
