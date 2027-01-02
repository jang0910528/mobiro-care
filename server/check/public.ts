import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { must, one, pool, q, settings, type Row } from '../core.ts'
import { day, idOf } from '../http.ts'
import { checkDays, checkSlots, priceNow, PROMO, travelFee } from './bookings.ts'

export const LIVE_EXPERT = `e.status='approved' AND u.status='active'`
// 공개 정보만 고른다. 연락처와 계좌는 여기에 넣지 않는다
const CARD = `e.id,u.name,e.intro,e.notice,e.career_years,e.career,e.certificates,e.brands,e.equipment,e.excluded_classes,e.ev,e.approved_at,
  (SELECT f.id FROM files f WHERE f.kind='expert_photo' AND f.ref_id=e.id ORDER BY f.created_at DESC LIMIT 1) AS photo`
// 전문가가 자기에게 신청해 본 시험 예약의 후기는 세지 않는다
const REAL = `EXISTS (SELECT 1 FROM check_bookings t WHERE t.id=r.booking_id AND t.is_test=e.is_test)`
export const STATS = `(SELECT json_build_object('rating',round(avg(r.rating),1),'reviews',count(*),'completed',(SELECT count(*) FROM check_bookings b WHERE b.expert_id=e.id AND b.status='completed' AND b.is_test=e.is_test)) FROM check_reviews r WHERE ${REAL} AND r.expert_id=e.id AND r.status<>'hidden') AS stats`
const RATING = `(SELECT avg(r.rating) FROM check_reviews r WHERE ${REAL} AND r.expert_id=e.id AND r.status<>'hidden') DESC NULLS LAST`
const RECENT = `(SELECT count(*) FROM check_bookings b JOIN check_inspections i ON i.booking_id=b.id WHERE b.expert_id=e.id AND b.status='completed' AND b.is_test=e.is_test AND i.published_at>now()-interval '90 days') DESC`
const REGIONS = `(SELECT json_agg(json_build_object('region_id',r.region_id,'travel_fee',${travelFee('r')},'name_ko',g.name_ko,'name_vi',g.name_vi,'city',g.city) ORDER BY g.sort) FROM check_expert_regions r JOIN regions g ON g.id=r.region_id WHERE r.expert_id=e.id AND g.active) AS regions`
// 이름은 첫 글자만, 등급은 고객이 동의했을 때만 보인다
const REVIEW = `SELECT r.id,r.rating,r.keywords,r.body,r.reply,r.created_at,left(coalesce(r.manual->>'name',cu.name),1)||'**' AS author,c.make,CASE WHEN starts_with(lower(c.model),lower(c.make)) THEN '' ELSE c.make||' ' END||c.model AS model,
    coalesce(r.manual->>'year',i.vehicle->>'year')::int AS year,r.manual IS NOT NULL AS by_mobiro,r.edited_at IS NOT NULL AS edited,(SELECT coalesce(json_agg(f.id ORDER BY f.created_at),'[]') FROM files f WHERE f.kind='check_review' AND f.ref_id=r.id) AS photos,CASE WHEN r.share_result THEN p.content->'result'->>'grade' END AS grade, CASE WHEN r.share_result THEN (p.content->'result'->'counts'->>'defect')::int END AS defects
  FROM check_reviews r LEFT JOIN check_bookings b ON b.id=r.booking_id LEFT JOIN users cu ON cu.id=r.user_id CROSS JOIN LATERAL (SELECT coalesce(r.manual->>'make',b.vehicle->>'make') AS make,coalesce(r.manual->>'model',b.vehicle->>'model') AS model) c LEFT JOIN check_inspections i ON i.booking_id=b.id LEFT JOIN LATERAL (SELECT content FROM check_reports WHERE booking_id=b.id ORDER BY edition DESC LIMIT 1) p ON true`

export default async function (app: FastifyInstance) {
  app.get('/api/check/catalog', async () => {
    const s = await settings(), live = must(await one(`SELECT ${PROMO} AS live`)).live
    return {
      promo: live ? { until: s.check_promo_until ?? null } : null,
      classes: await q(`SELECT code,name_ko,name_vi,${priceNow('c')} FROM check_classes c ORDER BY sort`), models: await q('SELECT id,make,model,class,ev FROM check_models WHERE active ORDER BY sort, make, model'),
      contractPrice: s.check_contract_price, cancelFee: s.check_cancel_fee, travelMax: s.check_travel_max,
    }
  })
  app.get('/api/check/experts', async (req) => {
    const f = z.object({ model: z.coerce.number().int().optional(), make: z.string().trim().max(40).optional(), region: z.coerce.number().int().optional(), date: day.optional(), ev: z.string().optional(), sort: z.enum(['recommended', 'career', 'new', 'rating']).default('recommended') }).parse(req.query)
    const m = f.model ? must(await one(`SELECT m.*, ${priceNow('c')} FROM check_models m JOIN check_classes c ON c.code=m.class WHERE m.id=$1 AND m.active`, [f.model]), 'model_not_found') : null
    const find = async (region?: number, date?: string) => {
      const rows = await q(`SELECT ${CARD},${STATS},${REGIONS},${travelFee('x')} AS travel_fee,e.hours,e.closed_dates FROM check_experts e JOIN users u ON u.id=e.user_id LEFT JOIN check_expert_regions x ON x.expert_id=e.id AND x.region_id=$1
        WHERE ${LIVE_EXPERT} AND ($1::int IS NULL OR x.region_id IS NOT NULL) AND EXISTS (SELECT 1 FROM check_expert_regions r WHERE r.expert_id=e.id)
          AND ($2::text IS NULL OR NOT $2=ANY(e.excluded_classes)) AND (NOT $3::bool OR e.ev)
          AND ($5::text IS NULL OR '*'=ANY(e.brands) OR EXISTS (SELECT 1 FROM unnest(e.brands) b WHERE regexp_replace(lower(b),'[^a-z0-9]','','g')=regexp_replace(lower($5),'[^a-z0-9]','','g')))
        ORDER BY ${{ recommended: `EXISTS (SELECT 1 FROM unnest(e.brands) b WHERE lower(b)=lower($4)) DESC, ($4::text IS NOT NULL AND '*'=ANY(e.brands)) DESC, ${RATING}, ${RECENT}, e.career_years DESC, e.approved_at`, career: '($4::text IS NULL), e.career_years DESC, e.approved_at', new: '($4::text IS NULL), e.approved_at DESC', rating: `($4::text IS NULL), ${RATING}, ${RECENT}, e.career_years DESC, e.approved_at` }[f.sort]} LIMIT 100`,
        [region ?? null, m?.class ?? null, f.ev === '1' || !!m?.ev, m?.make ?? null, f.make || null])
      const experts = []
      for (const { hours, closed_dates, ...e } of rows) {
        if (date && !(await checkSlots(pool, { id: e.id, hours, closed_dates }, date)).some((s) => s.free)) continue
        const add = (v: number | null | undefined) => v != null && region ? v + e.travel_fee : null
        experts.push({ ...e, price: add(m?.price), regular: add(m?.regular) })
      }
      return experts
    }
    let experts: Row[] = await find(f.region, f.date), eased: string[] = []
    // 맞는 전문가가 없으면 날짜, 지역 순서로 조건을 풀어 가장 가까운 결과를 보여 준다. 차에 맞지 않는 전문가는 넣지 않는다
    for (const drop of [['date'], ['region'], ['region', 'date']]) {
      if (experts.length || !drop.every((k) => f[k as 'date' | 'region'])) continue
      const noDate = drop.includes('date')
      experts = await find(drop.includes('region') ? undefined : f.region, noDate ? undefined : f.date)
      if (noDate) {
        const near = []
        for (const e of experts) {
          const days = await checkDays(pool, must(await one('SELECT * FROM check_experts WHERE id=$1', [e.id])))
          if (days.length) near.push({ ...e, first_day: days.find((d) => d >= f.date!) ?? days.at(-1) })
        }
        experts = near
      }
      if (experts.length) eased = drop
    }
    return { experts, eased }
  })
  app.get('/api/check/experts/:id', async (req) => ({
    expert: must(await one(`SELECT ${CARD},${STATS},${REGIONS},e.hours FROM check_experts e JOIN users u ON u.id=e.user_id WHERE e.id=$1 AND ${LIVE_EXPERT}`, [idOf(req)])),
    reviews: await q(`${REVIEW} WHERE r.expert_id=$1 AND (r.manual IS NOT NULL OR b.is_test=(SELECT is_test FROM check_experts WHERE id=$1)) AND r.status<>'hidden' ORDER BY r.created_at DESC LIMIT 50`, [idOf(req)]),
  }))
  // 홈의 후기. 검수를 마친 고객이 글을 남긴 것과 관리자가 받아 올린 것을(by_mobiro), 별점으로 고르지 않고 최신순으로 보인다. 시험 예약은 뺀다
  app.get('/api/check/reviews', async (req) => {
    const f = z.object({ stars: z.enum(['5', '4', 'low']).optional(), make: z.string().trim().max(40).default('') }).parse(req.query)
    const shown = `r.status<>'hidden' AND NOT coalesce(b.is_test,false) AND btrim(r.body)<>''`
    return {
      reviews: await q(`${REVIEW} WHERE ${shown} AND ${{ all: 'true', 5: 'r.rating=5', 4: 'r.rating=4', low: 'r.rating<=3' }[f.stars ?? 'all']} AND ($1='' OR c.make=$1) ORDER BY r.created_at DESC LIMIT 60`, [f.make]),
      makes: (await q(`SELECT DISTINCT coalesce(r.manual->>'make',b.vehicle->>'make') AS make FROM check_reviews r LEFT JOIN check_bookings b ON b.id=r.booking_id WHERE ${shown} ORDER BY 1`)).map((x) => x.make).filter(Boolean),
    }
  })
  app.get('/api/check/experts/:id/days', async (req) => ({ days: await checkDays(pool, must(await one(`SELECT e.* FROM check_experts e JOIN users u ON u.id=e.user_id WHERE e.id=$1 AND ${LIVE_EXPERT}`, [idOf(req)]))) }))
  app.get('/api/check/experts/:id/slots', async (req) => {
    const { date } = z.object({ date: day }).parse(req.query)
    const e = must(await one(`SELECT e.* FROM check_experts e JOIN users u ON u.id=e.user_id WHERE e.id=$1 AND ${LIVE_EXPERT}`, [idOf(req)]))
    return { slots: (await checkSlots(pool, e, date)).map((s) => ({ time: s.time, free: s.free })) }
  })
}
