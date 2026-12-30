import { z } from 'zod';
import { LEAD_STAGES } from '../models/Lead.js';
import { CONTACT_TYPES } from '../models/CrmActivity.js';

const id = z.string().regex(/^[a-f0-9]{24}$/i, 'Please choose a valid record');
const text = (max) => z.string().trim().max(max);
const emptyToNull = (schema) => z.preprocess((v) => (v === '' ? null : v), schema.nullable());
const money = emptyToNull(z.coerce.number().min(0).max(1_000_000_000));
const moment = emptyToNull(z.string().datetime({ offset: true }));
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Please choose a date');
const phone = z.string().trim().regex(/^\+?[\d -]{10,16}$/, 'Please enter a valid phone number');
const email = z.string().trim().email().or(z.literal(''));
const wrap = (body, params = z.object({}).optional()) => z.object({ body, params, query: z.object({}).passthrough().optional() });
const withId = z.object({ id });

const lead = {
  guestName: text(120).min(2),
  guestPhone: phone,
  guestEmail: email.optional(),
  pickup: text(300).min(2),
  drop: text(300).min(2),
  journeyDate: day,
  journeyTime: text(60),
  returnDate: day.or(z.literal('')).optional(),
  passengers: z.coerce.number().int().min(1).max(2000),
  busType: text(200).optional(),
  purpose: text(300).optional(),
  notes: text(2000).optional(),
};

export const crmLeadCreateSchema = wrap(z.object({ ...lead, journeyTime: text(60).optional(), budget: money.optional() }));
export const crmLeadUpdateSchema = wrap(
  z.object({ ...lead, stage: z.enum(LEAD_STAGES), budget: money, dealValue: money, nextFollowUpAt: moment, lostReason: text(500) }).partial(),
  withId,
);
export const crmActivitySchema = wrap(
  z.object({ type: z.enum(CONTACT_TYPES), note: text(2000).min(2), nextFollowUpAt: moment.optional(), stage: z.enum(LEAD_STAGES).optional() }),
  withId,
);
export const crmBookSchema = wrap(
  z.object({ price: z.coerce.number().positive().max(1_000_000_000), paymentType: z.enum(['advance', 'full']).default('advance'), email: z.string().trim().email().optional().or(z.literal('')) }),
  withId,
);
export const crmAssignSchema = wrap(z.object({ leadIds: z.array(id).min(1).max(200), staffId: id.nullable() }));
export const staffCreateSchema = wrap(
  z.object({ name: text(120).min(2), email: z.string().trim().email(), phone: phone.or(z.literal('')).optional(), designation: text(120).optional(), password: z.string().min(8).max(72) }),
);
export const staffUpdateSchema = wrap(
  z.object({ name: text(120).min(2), phone: phone.or(z.literal('')), designation: text(120), blocked: z.boolean(), password: z.string().min(8).max(72) }).partial(),
  withId,
);
export const crmIdSchema = z.object({ body: z.any(), params: withId, query: z.object({}).passthrough().optional() });
