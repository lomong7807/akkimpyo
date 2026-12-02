-- 라인의 장부·계좌 두 컬럼에 함수 종속 확장 통계를 만든다(이슈 #535).
-- 계좌는 장부 하나에 속해 account_id가 ledger_id를 정한다. 플래너는 이를 모르고 두 조건의 선택도를 곱해
-- 계좌로 거른 라인을 지나치게 적게 추정한다. generic 계획은 큰 장부의 라인 2만 행을 1행으로 보고, 장부·계좌
-- 인덱스(V29)로 라인을 바깥에 두는 계획을 고를 수 있었다. 거래 목록 필터 합계의 CI 측정(PR #552)에서
-- 통계 없이 4.3초, 통계와 함께 0.8ms였다. 앱이 쓰는 custom 계획(#112)은 모양이 그대로이고 추정만 실제에 가까워졌다.
-- 통계 값은 ANALYZE 때 채워지므로 라인 테이블을 바로 ANALYZE한다. 테이블과 데이터는 바꾸지 않는다.
-- 두 문장 모두 읽기·쓰기를 막지 않는 잠금(SHARE UPDATE EXCLUSIVE)만 잡고, 바로 전 버전 앱과 맞는다.
-- 되돌리기는 이 파일을 고치지 않고 DROP STATISTICS를 담은 새 마이그레이션으로 한다.
CREATE STATISTICS st_transaction_line_ledger_account (dependencies) ON ledger_id, account_id FROM transaction_line;
ANALYZE transaction_line;
