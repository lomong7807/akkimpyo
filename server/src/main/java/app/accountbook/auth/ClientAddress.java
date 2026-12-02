package app.accountbook.auth;

/** 보안 감사 기록(#567)의 클라이언트 IP. 요청을 아는 api가 준다(api는 auth를 쓰고 auth는 api를 모른다). */
public interface ClientAddress {

    /** 지금 요청의 클라이언트 IP. 요청 밖이거나 IP로 읽을 수 없으면 null. */
    String current();
}
