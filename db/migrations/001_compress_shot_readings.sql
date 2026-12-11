-- 2단계 마지막 작업: raw.shot_readings 압축. 라인이 하나라 segmentby는 두지 않고 row_no 순으로 묶는다.
-- 정책은 7일보다 오래된 청크를 압축한다(원본은 2021년 값이라 모든 청크가 대상).
-- 원본을 다시 적재해야 하면 먼저 푼다: select decompress_chunk(c, true) from show_chunks('raw.shot_readings') c;
alter table raw.shot_readings set (timescaledb.compress, timescaledb.compress_orderby = 'row_no');
select add_compression_policy('raw.shot_readings', interval '7 days');
