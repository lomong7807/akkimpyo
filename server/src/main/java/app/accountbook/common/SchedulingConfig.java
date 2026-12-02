package app.accountbook.common;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

/**
 * 매일 도는 정리 작업(휴지통 30일 자동 삭제 #9, refresh token 정리 #132, 비밀번호 재설정 토큰 정리 #503, 탈퇴 영구 삭제
 * #506, 보안 감사 기록 정리 #567, 삭제 기록 파일 정리 #140)을 켠다. 작업마다 cron 설정을 {@code -}로 두면 그 작업만 꺼진다.
 * 웹 서버로 뜰 때만 켠다. 웹 없이 뜨는 삭제 기록 다시 적용(#140)이 도는 동안 정리 작업이 DB를 바꾸지 않게 한다.
 */
@Configuration(proxyBeanMethods = false)
@ConditionalOnWebApplication
@EnableScheduling
public class SchedulingConfig {
}
