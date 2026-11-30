-- 월별 통계(카테고리별 합계, 최상위 카테고리로 묶기 전)
-- 코드: MonthlyStatsQuery.monthly
-- SQL은 손으로 쓴 것이 아니다. 테스트를 SQL 로그를 켜고 돌려 Hibernate가 보낸 문장을 그대로 가져왔고,
-- ?만 psql 변수로 바꿨다(MonthlyStatsQueryTest).
-- 가져온 날 2026-11-30, 코드 main 4ff4524(V24), Spring Boot 4.2.0, Hibernate 7.4.15.Final, pgJDBC 42.7.14.
--
-- 변수: ledger_no(기본 1), month(기본 2026-10)
--       explain(기본 'EXPLAIN (ANALYZE, BUFFERS)', -v explain= 로 비우면 쿼리만 실행)
--       generic(기본 off. on이면 값을 문장에 넣지 않고 PREPARE한 뒤 일반 계획을 강제해 EXECUTE한다)
\set ON_ERROR_STOP on

\if :{?explain}
\else
  \set explain 'EXPLAIN (ANALYZE, BUFFERS)'
\endif
\if :{?generic}
\else
  \set generic off
\endif
\if :{?ledger_no}
\else
  \set ledger_no 1
\endif
SELECT md5('perf-ledger-' || :ledger_no)::uuid AS ledger_id \gset
\if :{?month}
\else
  \set month 2026-10
\endif
SELECT (:'month' || '-01')::date AS first_day,
       ((:'month' || '-01')::date + interval '1 month')::date AS next_first_day \gset
\set canceled CANCELED

-- PREPARE의 타입은 SQL 로그의 바인드 타입과 같다.
\if :generic
  \set head 'PREPARE q (uuid, uuid, date, date, varchar) AS'
  \set p1 $1
  \set p2 $2
  \set p3 $3
  \set p4 $4
  \set p5 $5
\else
  \set head :explain
  \set p1 :'ledger_id'
  \set p2 :'ledger_id'
  \set p3 :'first_day'
  \set p4 :'next_first_day'
  \set p5 :'canceled'
\endif

:head
select coalesce(c1_0.parent_id,c1_0.id),c1_0.id,c1_0.kind,cast(sum(tl1_0.amount) as numeric(38,0)) from transaction_line tl1_0 join transaction t1_0 on t1_0.id=tl1_0.transaction_id join category c1_0 on c1_0.id=tl1_0.category_id where tl1_0.ledger_id=:p1 and t1_0.ledger_id=:p2 and t1_0.occurred_on>=:p3 and t1_0.occurred_on<:p4 and t1_0.deleted_at is null and t1_0.status<>:p5 group by c1_0.parent_id,c1_0.id,c1_0.kind having sum(tl1_0.amount)<>0;

\if :generic
  SET plan_cache_mode = force_generic_plan;
  :explain EXECUTE q (:'ledger_id', :'ledger_id', :'first_day', :'next_first_day', :'canceled');
  DEALLOCATE q;
\endif
