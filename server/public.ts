import type { FastifyInstance } from 'fastify'
import { termsForBoot } from './check/terms.ts'
import { mailOn } from './mail.ts'
import { zaloOn } from './zalo.ts'
import { z } from 'zod'
import { idOf, uuid } from './http.ts'
import { checkOpen, cfg, localDate, must, one, pool, q, settings } from './core.ts'
import { daySlots } from './bookings.ts'

export const DIST = (lat: string, lng: string, t = 's') => `round((6371*acos(least(1,sin(radians(${lat}))*sin(radians(${t}.lat))+cos(radians(${lat}))*cos(radians(${t}.lat))*cos(radians(${t}.lng-${lng})))))::numeric,1)`
const PROMO = `(p.promo_price IS NOT NULL AND COALESCE(p.promo_from,'-infinity') <= (now() AT TIME ZONE c.timezone)::date AND COALESCE(p.promo_to,'infinity') >= (now() AT TIME ZONE c.timezone)::date)`
export const PRICE = `CASE WHEN ${PROMO} THEN p.promo_price ELSE p.price END`
export const PRODUCT = `p.id,p.shop_id,p.category_id,p.name_ko,p.name_vi,p.desc_ko,p.desc_vi,p.price,${PRICE} AS sale_price,p.price_type,p.promo_to,p.options,p.part_brand,p.duration_min,p.warranty,p.brands,
  (SELECT f.id FROM files f WHERE f.kind='product' AND f.ref_id=p.id ORDER BY f.created_at DESC LIMIT 1) AS photo`
const STATS = `(SELECT json_build_object('rating',round(avg(r.overall),1),'reviews',count(*)) FROM reviews r WHERE r.shop_id=s.id AND r.status<>'hidden') AS stats,
  (SELECT count(*) FROM bookings b WHERE b.shop_id=s.id AND b.status='closed') AS done,
  (SELECT f.id FROM files f WHERE f.kind='shop_photo' AND f.ref_id=s.id ORDER BY f.created_at LIMIT 1) AS photo`
const LIVE = `s.status='approved' AND NOT s.restricted`

export default async function (app: FastifyInstance) {
  app.get('/api/bootstrap', async (req) => {
    const { service } = z.object({ service: z.enum(['care', 'check']).default('care') }).parse(req.query)
    const s = await settings(), terms = service === 'check' ? await termsForBoot() : { texts: [], final: [] }
    return {
    countries: await q('SELECT code,currency,dial_code,timezone,default_lang FROM countries WHERE active'),
    regions: await q('SELECT id,country,city,name_ko,name_vi,lat,lng FROM regions WHERE active AND $1=ANY(services) ORDER BY sort', [service]),
    categories: await q('SELECT id,slug,name_ko,name_vi,icon,mode,interval_km,interval_months FROM categories WHERE active AND deleted_at IS NULL ORDER BY sort'),
    translations: [...await q('SELECT key,lang,value FROM translations'), ...terms.texts],
    map: { tiles: cfg.mapTiles, attribution: cfg.mapAttribution },
    otp: !!cfg.smsUrl || cfg.otpEcho, zalo: zaloOn(), mail: mailOn(), mobiro: { sso: !!cfg.ssoUrl, returnUrl: cfg.returnUrl },
    check: { url: cfg.checkOrigin, open: checkOpen(s), banner3d: (s.check_example?.banner as string | null) ?? null, final: terms.final },
    }
  })

  app.get('/api/home', async (req) => {
    const { region } = z.object({ region: z.coerce.number().int().default(1) }).parse(req.query)
    const r = must(await one('SELECT * FROM regions WHERE id=$1', [region]))
    return {
      banners: await q(`SELECT id,title_ko,title_vi,body_ko,body_vi,link,position,sponsored,(SELECT f.id FROM files f WHERE f.kind='banner' AND f.ref_id=b.id ORDER BY created_at DESC LIMIT 1) photo FROM banners b WHERE active AND starts_at<=CURRENT_DATE AND (ends_at IS NULL OR ends_at>=CURRENT_DATE) ORDER BY sort`),
      shops: await q(`SELECT s.id,s.name,s.address,s.verified,s.recommended,s.kind,${DIST('$1::float8', '$2::float8')} AS km,${STATS} FROM shops s WHERE ${LIVE} AND s.country=$3 ORDER BY s.recommended DESC, km LIMIT 6`, [r.lat, r.lng, r.country]),
      products: await q(`SELECT ${PRODUCT},s.name AS shop_name,${DIST('$1::float8', '$2::float8')} AS km,(SELECT count(*) FROM bookings b WHERE b.product_id=p.id) AS booked
        FROM products p JOIN shops s ON s.id=p.shop_id JOIN countries c ON c.code=s.country WHERE ${LIVE} AND p.active AND p.deleted_at IS NULL AND p.price_type<>'quote' AND s.country=$3
        ORDER BY ${PROMO} DESC, booked DESC, km LIMIT 8`, [r.lat, r.lng, r.country]),
      reviews: await q(`SELECT r.id,r.overall,r.body,r.created_at,s.id AS shop_id,s.name AS shop_name FROM reviews r JOIN shops s ON s.id=r.shop_id WHERE r.status='visible' AND r.body<>'' AND ${LIVE} ORDER BY r.created_at DESC LIMIT 4`),
      notices: await q('SELECT id,title_ko,title_vi,body_ko,body_vi,created_at FROM notices WHERE active ORDER BY created_at DESC LIMIT 10'),
    }
  })

  app.get('/api/shops', async (req) => {
    const f = z.object({
      region: z.coerce.number().int().optional(), lat: z.coerce.number().optional(), lng: z.coerce.number().optional(), category: z.coerce.number().int().optional(),
      kind: z.enum(['official', 'independent']).optional(), brand: z.string().max(40).optional(), ev: z.string().optional(), verified: z.string().optional(), q: z.string().max(60).optional(), max: z.coerce.number().optional(), date: z.iso.date().optional(),
      sort: z.enum(['distance', 'price', 'rating', 'recommended']).default('distance'),
    }).parse(req.query)
    const region = f.region ? await one('SELECT * FROM regions WHERE id=$1', [f.region]) : undefined
    const at = f.lat != null && f.lng != null ? { lat: f.lat, lng: f.lng } : region ?? must(await one('SELECT * FROM regions ORDER BY sort LIMIT 1'))
    const rows = await q(
      `SELECT * FROM (SELECT s.id,s.name,s.address,s.lat,s.lng,s.kind,s.ev,s.mobile_service,s.verified,s.recommended,s.region_id,s.brands,s.hours,s.closed_dates,s.slot_minutes,s.slot_capacity,c.timezone,${DIST('$1::float8', '$2::float8')} AS km,${STATS},
        (SELECT min(${PRICE}) FROM products p WHERE p.shop_id=s.id AND p.active AND p.deleted_at IS NULL AND p.price_type<>'quote' AND ($3::int IS NULL OR p.category_id=$3)) AS from_price
       FROM shops s JOIN countries c ON c.code=s.country WHERE ${LIVE}
        AND ($3::int IS NULL OR $3=ANY(s.category_ids) OR EXISTS (SELECT 1 FROM products p WHERE p.shop_id=s.id AND p.category_id=$3 AND p.active AND p.deleted_at IS NULL))
        AND ($4::text IS NULL OR s.kind=$4) AND ($5::text IS NULL OR s.brands='{}' OR EXISTS (SELECT 1 FROM unnest(s.brands) x WHERE lower(x)=lower($5)))
        AND (NOT $6::bool OR s.ev) AND (NOT $7::bool OR s.verified)
        AND ($8::text IS NULL OR s.name ILIKE $8 OR s.address ILIKE $8 OR EXISTS (SELECT 1 FROM products p WHERE p.shop_id=s.id AND p.active AND p.deleted_at IS NULL AND (p.name_ko ILIKE $8 OR p.name_vi ILIKE $8)))
        AND ($9::int IS NULL OR s.region_id=$9)) t
       WHERE ($10::bigint IS NULL OR from_price<=$10)
       ORDER BY ${{ distance: 'km', price: 'from_price NULLS LAST, km', rating: "(stats->>'rating')::numeric DESC NULLS LAST, km", recommended: 'recommended DESC, km' }[f.sort]} LIMIT 60`,
      [at.lat, at.lng, f.category ?? null, f.kind ?? null, f.brand || null, f.ev === '1', f.verified === '1', f.q ? `%${f.q.replace(/[%_\\]/g, '\\$&')}%` : null, f.lat == null ? f.region ?? null : null, f.max ?? null])
    const out = []
    for (const { hours, closed_dates, slot_minutes, slot_capacity, timezone, ...s } of rows) {
      if (f.date && !(await daySlots(pool, { id: s.id, hours, closed_dates, slot_minutes, slot_capacity }, timezone, f.date, 60)).some((x) => x.left > 0)) continue
      out.push(s)
    }
    return { shops: out, center: { lat: at.lat, lng: at.lng } }
  })

  app.get('/api/shops/:id', async (req) => {
    const id = idOf(req)
    const shop = must(await one(`SELECT s.id,s.name,s.address,s.phone,s.lat,s.lng,s.kind,s.ev,s.mobile_service,s.brands,s.category_ids,s.equipment,s.mechanics,s.description_ko,s.description_vi,s.warranty,s.hours,s.closed_dates,s.verified,s.recommended,c.currency,c.timezone,${STATS} FROM shops s JOIN countries c ON c.code=s.country WHERE s.id=$1 AND ${LIVE}`, [id]))
    return {
      shop,
      photos: (await q(`SELECT id FROM files WHERE kind='shop_photo' AND ref_id=$1 ORDER BY created_at`, [id])).map((f) => f.id),
      products: await q(`SELECT ${PRODUCT} FROM products p JOIN shops s ON s.id=p.shop_id JOIN countries c ON c.code=s.country WHERE p.shop_id=$1 AND p.active AND p.deleted_at IS NULL ORDER BY p.category_id, sale_price`, [id]),
      reviews: await q(`SELECT r.id,r.price,r.quality,r.kindness,r.punctual,r.clean,r.overall,r.body,r.reply,r.created_at,left(u.name,1)||'**' AS author,b.title_ko,b.title_vi,
        (SELECT json_agg(f.id) FROM files f WHERE f.kind='review' AND f.ref_id=r.id) AS photos FROM reviews r JOIN users u ON u.id=r.user_id JOIN bookings b ON b.id=r.booking_id WHERE r.shop_id=$1 AND r.status<>'hidden' ORDER BY r.created_at DESC LIMIT 50`, [id]),
    }
  })

  app.get('/api/shops/:id/slots', async (req) => {
    const { date, product } = z.object({ date: z.iso.date(), product: uuid.optional() }).parse(req.query)
    const shop = must(await one(`SELECT s.*, c.timezone FROM shops s JOIN countries c ON c.code=s.country WHERE s.id=$1 AND ${LIVE}`, [idOf(req)]))
    const p = product ? must(await one('SELECT duration_min FROM products WHERE id=$1 AND shop_id=$2', [product, shop.id])) : { duration_min: 60 }
    return { today: localDate(new Date(), shop.timezone), slots: (await daySlots(pool, shop, shop.timezone, date, p.duration_min)).map((s) => ({ time: s.time, left: s.left })) }
  })
}
