-- 부품을 바꿀 수 있는 묶음에 '교체 필요' 문구를 더한다. 타이어·브레이크에는 이미 있다.
-- 서류, 사고·골격, 침수·부식, 시운전은 부품이 아니라 흔적이나 증상을 보는 묶음이라 넣지 않는다.
-- 문구만 늘어 답과 점수는 그대로이고, 발행한 리포트는 문구를 따로 담고 있어 바뀌지 않는다.
-- 진행 중인 검수에서도 고를 수 있게 판을 새로 만들지 않고 더한다.
UPDATE check_checklists c SET content = jsonb_set(c.content, '{sections}', (
  SELECT jsonb_agg(CASE
    WHEN s->>'code' IN ('body','engine','drive','ev','hybrid','under','elec','cabin')
      AND jsonb_array_length(s->'phrases') < 20
      AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(s->'phrases') p WHERE p->>'code' = 'replace' OR p->>'ko' = '교체 필요' OR lower(p->>'vi') = 'cần thay')
    THEN jsonb_set(s, '{phrases}', (s->'phrases') || '[{"code":"replace","ko":"교체 필요","vi":"Cần thay"}]'::jsonb)
    ELSE s END ORDER BY n)
  FROM jsonb_array_elements(c.content->'sections') WITH ORDINALITY AS x(s, n)));
