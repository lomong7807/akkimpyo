package app.accountbook.auth;

/**
 * 비밀번호 재설정 링크를 받는 사람에게 보낸다(#503, F-012). 요청의 트랜잭션이 커밋한 뒤 메일 스레드에서 부른다. 구현은
 * {@link PasswordResetMailConfig}가 프로파일로 고른다. 실제 메일 발송은 아직 정하지 않았다.
 */
interface PasswordResetMailer {

    /**
     * @param address 가입할 때 맞춘(P-101) 받는 주소
     * @param link 토큰 원문을 # 뒤에 담은 링크. 로그에 남기지 않는다
     */
    void send(String address, String link);
}
