import { z } from 'zod';
import { RENTAL_GROUPS } from '../models/RentalCategory.js';

const parseJson = (v) => {
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
};
const json = (schema) => z.preprocess(parseJson, schema);
const bool = z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean());
const text = (max) => z.string().trim().max(max);
const list = json(z.array(text(200)).max(300));

/** People write distances as "4 km", "approx 12.5 kms" or "500 m". Text without any number stays as it is and is reported. */
const readKm = (v) => {
  if (typeof v !== 'string') return v;
  const s = v.trim().replace(/(\d),(?=\d)/g, '$1');
  if (!s || /^(-+|n\/?a|nil)$/i.test(s)) return null;
  const hit = /\d+(?:\.\d+)?/.exec(s);
  if (!hit) return v;
  const inMetres = /^\s*(m|mtrs?|met(er|re)s?)\b/i.test(s.slice(hit.index + hit[0].length));
  return inMetres ? Number(hit[0]) / 1000 : Number(hit[0]);
};
const kmOrEmpty = z.preprocess(readKm, z.number().min(0).max(5000).nullable());
/** Empty clears the map point. "30.6990° N" is read as 30.699, and S or W as a minus. */
const readDegrees = (v) => {
  if (typeof v !== 'string') return v;
  const s = v.trim();
  if (!s) return null;
  const hit = /^(-?\d+(?:\.\d+)?)\s*°?\s*([NSEW])?$/i.exec(s);
  if (!hit) return v;
  return /[SW]/i.test(hit[2] || '') ? -Math.abs(Number(hit[1])) : Number(hit[1]);
};
const degrees = (max) => z.preprocess(readDegrees, z.number().min(-max).max(max).nullable());
const wrap = (body) => z.object({ body, params: z.object({ id: z.string().optional() }).optional(), query: z.object({}).passthrough().optional() });
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Please choose a date');

const category = z.object({
  name: text(90).min(2),
  slug: text(90).optional(),
  group: z.enum(RENTAL_GROUPS).optional(),
  tagline: text(1000).optional(),
  description: text(50000).optional(),
  options: list.optional(),
  bookingMode: z.enum(['instant', 'quote']).optional(),
  imageUrl: text(500).optional(),
  metaTitle: text(300).optional(),
  metaDescription: text(1000).optional(),
  featured: bool.optional(),
  sortOrder: z.coerce.number().optional(),
  status: z.enum(['active', 'hidden']).optional(),
});
export const categoryCreateSchema = wrap(category);
export const categoryUpdateSchema = wrap(category.partial());

const stop = json(z.object({ name: text(200), code: text(20).optional().default(''), distanceKm: kmOrEmpty.optional().default(null) }));
const city = z.object({
  name: text(80).min(2),
  slug: text(90).optional(),
  stateName: text(80).min(2),
  region: text(40).optional(),
  lat: degrees(90).optional(),
  lng: degrees(180).optional(),
  featured: bool.optional(),
  status: z.enum(['published', 'noindex', 'draft', 'archived']).optional(),
  description: text(50000).optional(),
  bestTime: text(300).optional(),
  busStand: text(300).optional(),
  airport: stop.optional(),
  railwayStation: stop.optional(),
  localAreas: list.optional(),
  nearbyCitySlugs: list.optional(),
  touristPlaces: json(z.array(z.object({ name: text(200).min(1), blurb: text(1000).optional().default(''), distanceKm: kmOrEmpty.optional().default(null) })).max(100)).optional(),
  image: json(z.object({ url: text(700), caption: text(160).optional(), credit: text(160).optional(), source: text(700).optional() })).optional(),
  metaTitle: text(300).optional(),
  metaDescription: text(1000).optional(),
});
export const cityCreateSchema = wrap(city);
export const cityUpdateSchema = wrap(city.partial());
export const cityImportSchema = wrap(
  z.object({ rows: z.array(z.object({ name: text(80).min(2), stateName: text(80).min(2), region: text(40).optional() })).min(1).max(1000) }),
);

const trip = {
  pickup: text(300).min(2, 'Please enter the pickup address'),
  drop: text(300).min(2, 'Please enter the drop address'),
  tripType: z.enum(['oneway', 'round']).default('oneway'),
  journeyDate: day,
  returnDate: day.optional().or(z.literal('')),
};
export const instantQuoteSchema = wrap(z.object({ ...trip, categorySlug: text(90).optional() }));
export const instantBookSchema = wrap(
  z.object({
    ...trip,
    journeyTime: z.string().regex(/^\d{2}:\d{2}$/, 'Please choose a pickup time'),
    passengers: z.coerce.number().int().min(1).max(100),
    vehicleSlug: text(90).min(1),
    name: text(80).min(2, 'Please enter your name'),
    phone: text(20).regex(/^(\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}$/, 'Please enter a valid 10 digit mobile number'),
    email: z.string().trim().email('Please enter a valid email'),
    paymentType: z.enum(['advance', 'full']).default('advance'),
    policyAccepted: z.boolean(),
    expectedTotal: z.coerce.number().optional(),
    purpose: text(80).optional(),
    notes: text(1000).optional(),
  }),
);
export const payTokenSchema = wrap(z.object({ payToken: z.string().min(20) }));
export const payVerifySchema = wrap(
  z.object({ payToken: z.string().min(20), razorpay_order_id: z.string().min(4), razorpay_payment_id: z.string().min(4), razorpay_signature: z.string().min(4) }),
);
