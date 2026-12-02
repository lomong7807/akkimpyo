package app.accountbook;

import app.accountbook.common.deletionlog.DeletionLogReplay;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.security.autoconfigure.UserDetailsServiceAutoConfiguration;

/** 스프링 부트가 만드는 기본 계정을 쓰지 않는다. 켜 두면 만든 비밀번호를 로그에 남긴다. */
@SpringBootApplication(exclude = UserDetailsServiceAutoConfiguration.class)
public class AccountBookApplication {

    public static void main(String[] args) throws Exception {
        if (args.length > 0 && DeletionLogReplay.COMMAND.equals(args[0])) {
            List<String> rest = List.of(args).subList(1, args.length);
            var context = replayApplication().run(rest.toArray(String[]::new));
            int code = context.getBean(DeletionLogReplay.class).run(rest,
                    new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8)), System.out);
            System.exit(SpringApplication.exit(context, () -> code));
        }
        SpringApplication.run(AccountBookApplication.class, args);
    }

    /** 삭제 기록을 다시 적용하는 명령(#140). 웹 서버 없이 떠서 요청을 받지 않고 정리 작업도 돌지 않는다. 끝나면 내려간다. */
    public static SpringApplication replayApplication() {
        return new SpringApplicationBuilder(AccountBookApplication.class).web(WebApplicationType.NONE).build();
    }
}
