import { z } from 'zod';

const parseJson = (v) => {
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
};
const json = (schema) => z.preprocess(parseJson, schema);
const text = (max) => z.string().trim().max(max);
const lines = json(z.array(text(1000)).max(100));
const priceOrEmpty = z.preprocess((v) => (v === '' || v === null ? null : v), z.coerce.number().positive().max(100_000_000).nullable());
const wrap = (body) => z.object({ body, params: z.object({ id: z.string().optional() }).optional(), query: z.object({}).passthrough().optional() });

const body = z.object({
  title: text(200).min(3),
  slug: text(120).optional(),
  shortDescription: text(500).optional(),
  overview: text(20000).optional(),
  pickupLocation: text(300).min(2),
  dropLocation: text(300).min(2),
  departure: text(300).optional(),
  vehicle: text(200).optional(),
  days: z.coerce.number().int().min(1).max(60).optional(),
  nights: z.coerce.number().int().min(0).max(60).optional(),
  price: z.coerce.number().positive().max(100_000_000),
  originalPrice: priceOrEmpty.optional(),
  priceUnit: z.enum(['person', 'group']).optional(),
  itinerary: json(z.array(z.object({ title: text(300), points: z.array(text(1000)).max(50) })).max(60)).optional(),
  inclusions: lines.optional(),
  exclusions: lines.optional(),
  terms: lines.optional(),
  metaTitle: text(300).optional(),
  metaDescription: text(1000).optional(),
  featured: z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean()).optional(),
  sortOrder: z.coerce.number().optional(),
  status: z.enum(['draft', 'published']).optional(),
  /** publicIds of gallery photos to keep; the others are deleted. */
  keepGallery: json(z.array(text(500)).max(50)).optional(),
});
export const packageCreateSchema = wrap(body);
export const packageUpdateSchema = wrap(body.partial());

export const packageEnquirySchema = z.object({
  body: z.object({
    name: text(120).min(2),
    phone: z.string().trim().regex(/^(\+?91[ -]?)?[6-9]\d{4}[ -]?\d{5}$/, 'Please enter a 10 digit Indian mobile number'),
    email: z.string().trim().email().optional().or(z.literal('')),
    travelDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Please choose a travel date'),
    travellers: z.coerce.number().int().min(1).max(2000),
    notes: text(1000).optional(),
  }),
  params: z.object({ slug: z.string().min(1) }),
  query: z.object({}).optional(),
});
