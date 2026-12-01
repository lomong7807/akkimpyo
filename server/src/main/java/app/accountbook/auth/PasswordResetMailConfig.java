package app.accountbook.auth;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;

/**
 * 비밀번호 재설정 메일의 구현을 프로파일로 고른다(#503). local은 링크를 콘솔에 찍고, 그 밖(운영의 프로파일 없음 포함)은 세기만
 * 한다. 링크를 찍는 구현이 운영에서 빈이 되지 않게 local만 고른다.
 */
@Configuration(proxyBeanMethods = false)
class PasswordResetMailConfig {

    @Bean
    @Profile("local")
    ConsolePasswordResetMailer consolePasswordResetMailer() {
        return new ConsolePasswordResetMailer();
    }

    @Bean
    @Profile("!local")
    CountingPasswordResetMailer countingPasswordResetMailer() {
        return new CountingPasswordResetMailer();
    }
}
