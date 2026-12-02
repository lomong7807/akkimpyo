-- 탈퇴 정리(F-020 (2), P-110, ADR 007 결정 5, 이슈 #109): 공유 장부에 남는 거래의 만든 사람(created_by)을 비울 수 있게 한다.
-- 결제한 사람(paid_by)은 처음부터 NULL을 허용했다(이체). 비우는 것은 탈퇴 영구 삭제 작업이 직접 한다. 두 FK(users)는 그대로
-- ON DELETE 기본값(거부)이라, 비우기가 빠지면 사용자 행 삭제가 실패해 드러난다. 제약을 푸는 것뿐이라 바로 전 버전 앱과 맞는다.
--
-- 되돌리기: 탈퇴 정리로 만든 사람이 비워진 거래가 하나라도 생기면 SET NOT NULL로 돌아갈 수 없다(비운 값은 다시 채울 수 없다).
-- 그런 거래가 없을 때만 ALTER TABLE transaction ALTER COLUMN created_by SET NOT NULL 로 바로 전 버전(V40)의 스키마로 돌아간다.
ALTER TABLE transaction ALTER COLUMN created_by DROP NOT NULL;
