package app.accountbook.user;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

/** 지금 약관 버전 설정({@link ConsentProperties})을 읽는다. 값이 없으면 여기서 기동이 멈춘다. */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(ConsentProperties.class)
class ConsentConfig {
}
