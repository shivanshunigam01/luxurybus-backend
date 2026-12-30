import mongoose from 'mongoose';
import { Booking } from '../models/Booking.js';
import { CONTACT_TYPES, CrmActivity } from '../models/CrmActivity.js';
import { Lead, LEAD_STAGES } from '../models/Lead.js';
import { Quote } from '../models/Quote.js';
import { Setting } from '../models/Setting.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { escapeRegex } from '../utils/escapeRegex.js';
import { displayStatusFromRaw } from '../utils/formatters.js';
import { parsePagination, paginatedResult } from '../utils/pagination.js';
import { appendBookingEvent, rebuildBookingSearchText } from './bookingLifecycle.service.js';
import { linkGuestLeadsToUser } from './leadLink.service.js';
import { createInAppNotification, notifyAdmins } from './notify.service.js';

const INDIA_OFFSET = '+05:30';
const oid = (id) => new mongoose.Types.ObjectId(String(id));
const isStaff = (user) => user.role === 'staff';
/** Every query starts from this, so staff can only ever reach their own leads. */
const scopeOf = (user) => (isStaff(user) ? { 'crm.assignedTo': oid(user.sub) } : {});

const BOOKED = { $or: [{ acceptedQuoteId: { $ne: null } }, { directBookingId: { $ne: null } }] };
const NOT_BOOKED = { acceptedQuoteId: null, directBookingId: null };
const isBooked = (lead) => Boolean(lead.acceptedQuoteId || lead.directBookingId);
/** "Won" is never stored: a lead is won exactly when it has a booking. */
const stageOf = (lead) => (isBooked(lead) ? 'won' : lead.crm?.stage || 'new');
const stageExpr = {
  $cond: [
    { $or: [{ $gt: ['$acceptedQuoteId', null] }, { $gt: ['$directBookingId', null] }] },
    'won',
    { $ifNull: ['$crm.stage', 'new'] },
  ],
};

const endOfTodayIndia = () => new Date(`${new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)}T23:59:59.999${INDIA_OFFSET}`);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const between = (from, to) => {
  const range = {};
  if (DAY.test(from || '')) range.$gte = new Date(`${from}T00:00:00.000${INDIA_OFFSET}`);
  if (DAY.test(to || '')) range.$lte = new Date(`${to}T23:59:59.999${INDIA_OFFSET}`);
  return Object.keys(range).length ? { createdAt: range } : {};
};

const toLead = (l) => ({
  id: String(l._id),
  name: l.guestName || l.customerId?.name || 'Guest',
  phone: l.guestPhone || l.customerId?.phone || '',
  email: l.guestEmail || l.customerId?.email || '',
  hasAccount: Boolean(l.customerId),
  pickup: l.pickup,
  drop: l.drop,
  journeyDate: l.journeyDate,
  journeyTime: l.journeyTime,
  returnDate: l.returnDate || '',
  passengers: l.passengers,
  busType: l.busType || '',
  purpose: l.purpose || '',
  notes: l.notes || '',
  source: l.source || 'form',
  createdAt: l.createdAt,
  stage: stageOf(l),
  assignedTo: l.crm?.assignedTo ? { id: String(l.crm.assignedTo._id || l.crm.assignedTo), name: l.crm.assignedTo.name || 'Staff' } : null,
  budget: l.crm?.budget ?? null,
  dealValue: l.crm?.dealValue ?? null,
  nextFollowUpAt: l.crm?.nextFollowUpAt || null,
  lastContactAt: l.crm?.lastContactAt || null,
  lostReason: l.crm?.lostReason || '',
});

const withPeople = (query) => query.select('+crm').populate('customerId', 'name email phone').populate('crm.assignedTo', 'name');

const findOwn = async (user, id) => {
  const lead = await Lead.findOne({ _id: id, ...scopeOf(user) }).select('+crm');
  // The same answer for "missing" and "someone else's", so ids of other leads reveal nothing.
  if (!lead) throw new ApiError(404, 'Lead not found');
  if (!lead.crm) lead.crm = {};
  return lead;
};

const log = (user, leadId, type, note, extra = {}) => CrmActivity.create({ leadId, userId: user.sub, type, note, ...extra });

export const listLeads = async (user, query = {}) => {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 25 });
  const and = [scopeOf(user), between(query.from, query.to)];
  if (query.stage === 'won') and.push(BOOKED);
  else if (LEAD_STAGES.includes(query.stage)) and.push(NOT_BOOKED, { 'crm.stage': query.stage === 'new' ? { $in: ['new', null] } : query.stage });
  if (query.followUp === 'due') and.push(NOT_BOOKED, { 'crm.nextFollowUpAt': { $ne: null, $lte: endOfTodayIndia() } });
  if (!isStaff(user)) {
    if (query.assigned === 'none') and.push({ 'crm.assignedTo': null });
    else if (mongoose.isValidObjectId(query.assigned)) and.push({ 'crm.assignedTo': oid(query.assigned) });
    if (mongoose.isValidObjectId(query.customerId)) and.push({ customerId: oid(query.customerId) });
  }
  const q = String(query.q || '').trim();
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    const people = await User.find({ role: { $in: ['customer', 'b2b'] }, $or: [{ name: re }, { email: re }, { phone: re }] }).limit(200).distinct('_id');
    and.push({ $or: [...['guestName', 'guestPhone', 'guestEmail', 'pickup', 'drop', 'purpose'].map((key) => ({ [key]: re })), { customerId: { $in: people } }] });
  }
  const filter = { $and: and };
  const sort = query.followUp === 'due' ? { 'crm.nextFollowUpAt': 1 } : { createdAt: -1 };
  const [rows, total] = await Promise.all([withPeople(Lead.find(filter)).sort(sort).skip(skip).limit(limit).lean(), Lead.countDocuments(filter)]);
  return paginatedResult({ items: rows.map(toLead), total, page, limit });
};

export const getLead = async (user, id) => {
  const lead = await withPeople(Lead.findOne({ _id: id, ...scopeOf(user) })).lean();
  if (!lead) throw new ApiError(404, 'Lead not found');
  const [activities, booking, quotes] = await Promise.all([
    CrmActivity.find({ leadId: lead._id }).sort({ createdAt: -1 }).limit(200).populate('userId', 'name role').lean(),
    Booking.findOne({ leadId: lead._id }).sort({ createdAt: -1 }).select('rawStatus subtotal gstAmount totalWithGst amountPaid').lean(),
    Quote.find({ leadId: lead._id }).sort({ amount: 1 }).populate('vendorId', 'companyName').lean(),
  ]);
  return {
    lead: toLead(lead),
    activities: activities.map((a) => ({ id: String(a._id), type: a.type, note: a.note, by: a.userId?.name || 'Removed user', at: a.createdAt, nextFollowUpAt: a.nextFollowUpAt })),
    booking: booking
      ? { id: String(booking._id), status: displayStatusFromRaw(booking.rawStatus), price: booking.subtotal, gst: booking.gstAmount, total: booking.totalWithGst, paid: booking.amountPaid }
      : null,
    quotes: quotes.map((x) => ({ id: String(x._id), vendor: x.vendorId?.companyName || 'Operator', amount: x.amount, status: x.status })),
  };
};

/** Phone enquiries and walk-ins. A lead added by staff belongs to that person. */
export const createLead = async (user, { budget = null, ...body }) => {
  const lead = await Lead.create({
    ...body,
    guestEmail: String(body.guestEmail || '').toLowerCase(),
    journeyTime: body.journeyTime || 'To be confirmed',
    source: 'crm',
    crm: { budget, ...(isStaff(user) ? { assignedTo: user.sub, assignedAt: new Date() } : {}) },
  });
  await log(user, lead._id, 'update', 'Lead added in the CRM');
  return getLead(user, lead._id);
};

const LABELS = {
  guestName: 'name', guestPhone: 'phone', guestEmail: 'email', journeyDate: 'travel date', journeyTime: 'time', returnDate: 'return date', busType: 'vehicle',
  dealValue: 'quoted price', nextFollowUpAt: 'next follow-up', lostReason: 'reason lost',
};
const CRM_KEYS = ['stage', 'budget', 'dealValue', 'nextFollowUpAt', 'lostReason'];
const TRIP_KEYS = ['pickup', 'drop', 'journeyDate', 'journeyTime', 'returnDate', 'passengers', 'busType'];

const show = (v) => (v == null || v === '' ? 'empty' : v instanceof Date ? v.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) : String(v));
const same = (a, b) => (a instanceof Date || b instanceof Date ? new Date(a || 0).getTime() === new Date(b || 0).getTime() : (a ?? '') === (b ?? ''));

export const updateLead = async (user, id, body) => {
  const lead = await findOwn(user, id);
  if (isBooked(lead) && [...TRIP_KEYS, 'stage', 'dealValue'].some((k) => body[k] !== undefined && !same(k === 'stage' || k === 'dealValue' ? lead.crm[k] : lead[k], body[k]))) {
    throw new ApiError(409, 'This lead is already booked. Trip details can only be changed from the booking.');
  }
  const changes = [];
  for (const [key, raw] of Object.entries(body)) {
    const target = CRM_KEYS.includes(key) ? lead.crm : lead;
    const value = key === 'nextFollowUpAt' && raw ? new Date(raw) : key === 'guestEmail' ? raw.toLowerCase() : raw;
    if (same(target[key], value)) continue;
    changes.push(`${LABELS[key] || key}: ${show(target[key])} → ${show(value)}`);
    target[key] = value;
  }
  if (lead.crm.stage === 'lost' && !lead.crm.lostReason) throw new ApiError(400, 'Please write why this lead was lost');
  if (lead.crm.stage === 'lost') lead.crm.nextFollowUpAt = null;
  if (changes.length) {
    await lead.save();
    await log(user, lead._id, 'update', changes.join('\n').slice(0, 4000));
  }
  return getLead(user, id);
};

export const addActivity = async (user, id, { type, note, nextFollowUpAt, stage }) => {
  const lead = await findOwn(user, id);
  if (stage === 'lost') throw new ApiError(400, 'Please mark the lead as lost from the details form, with a reason');
  if (type !== 'note') lead.crm.lastContactAt = new Date();
  // Logging a contact finishes the pending follow-up; a new one starts only when a date is given.
  if (nextFollowUpAt !== undefined || type !== 'note') lead.crm.nextFollowUpAt = nextFollowUpAt ? new Date(nextFollowUpAt) : null;
  if (!isBooked(lead)) {
    if (stage) lead.crm.stage = stage;
    else if (type !== 'note' && ['new', undefined].includes(lead.crm.stage)) lead.crm.stage = 'contacted';
  }
  await lead.save();
  await log(user, lead._id, type, note, { nextFollowUpAt: nextFollowUpAt ? new Date(nextFollowUpAt) : null });
  return getLead(user, id);
};

export const assignLeads = async (user, { leadIds, staffId }) => {
  let staff = null;
  if (staffId) {
    staff = await User.findOne({ _id: staffId, role: 'staff' }).select('name blocked').lean();
    if (!staff) throw new ApiError(404, 'Staff member not found');
    if (staff.blocked) throw new ApiError(400, 'This staff member is blocked. Unblock the account first.');
  }
  const ids = leadIds.map(oid);
  const target = staff?._id || null;
  const changing = await Lead.find({ _id: { $in: ids }, 'crm.assignedTo': target ? { $ne: target } : { $ne: null } }).distinct('_id');
  if (!changing.length) return { updated: 0 };
  await Lead.updateMany({ _id: { $in: changing } }, { $set: { 'crm.assignedTo': target, 'crm.assignedAt': target ? new Date() : null } });
  const note = staff ? `Assigned to ${staff.name}` : 'Assignment removed';
  await CrmActivity.insertMany(changing.map((leadId) => ({ leadId, userId: user.sub, type: 'assignment', note })));
  if (staff) {
    const n = changing.length;
    await createInAppNotification({ userId: staff._id, title: n === 1 ? 'A new lead was assigned to you' : `${n} new leads were assigned to you`, body: 'Open My Leads to start the follow-up.', type: 'lead', href: '/staff/leads' }).catch(() => {});
  }
  return { updated: changing.length };
};

/* ---------------- Booking a deal ---------------- */

const customerFor = async (lead, email) => {
  if (lead.customerId) return User.findById(lead.customerId);
  const address = String(email || lead.guestEmail || '').toLowerCase().trim();
  if (!address) throw new ApiError(400, 'Please enter the customer email. The booking and invoice are sent there.');
  const existing = await User.findOne({ email: address });
  if (existing) {
    if (existing.role !== 'customer') throw new ApiError(409, 'This email belongs to a staff, operator or company account. Please use the customer’s own email.');
    return existing;
  }
  // No password: the customer opens the account with "Forgot password", as with other bookings made without an account.
  return User.create({ email: address, name: lead.guestName || 'Customer', phone: lead.guestPhone || '', role: 'customer' });
};

export const bookDeal = async (user, id, { price, paymentType, email }) => {
  const lead = await findOwn(user, id);
  if (isBooked(lead)) throw new ApiError(409, 'This lead is already booked');
  const customer = await customerFor(lead, email);
  if (!customer) throw new ApiError(400, 'The customer account of this lead no longer exists');

  const settings = await Setting.findOne().sort({ createdAt: -1 }).lean();
  const round = (n) => Math.round(n * 100) / 100;
  const subtotal = round(price);
  const gstAmount = settings?.gstEnabled === false ? 0 : round((subtotal * Number(settings?.gstPercentage ?? 18)) / 100);
  const totalWithGst = round(subtotal + gstAmount);
  const commissionDeducted = round((subtotal * Number(settings?.vendorCommissionPercentage ?? 10)) / 100);
  const booking = new Booking({
    leadId: lead._id,
    customerId: customer._id,
    companyId: lead.companyId || null,
    source: 'crm',
    subtotal,
    gstAmount,
    totalWithGst,
    paymentType,
    advanceRequired: paymentType === 'full' ? totalWithGst : round((totalWithGst * Number(settings?.advancePercent ?? 30)) / 100),
    rawStatus: 'pending_payment',
    displayStatus: displayStatusFromRaw('pending_payment'),
    commissionDeducted,
    payoutAmount: round(subtotal - commissionDeducted),
  });
  await booking.validate();
  // Reserve the lead first: only one caller can win, so two clicks cannot create two bookings.
  const claimed = await Lead.updateOne(
    { _id: lead._id, ...NOT_BOOKED },
    { $set: { directBookingId: booking._id, customerId: customer._id, 'crm.dealValue': subtotal, 'crm.nextFollowUpAt': null, 'crm.lostReason': '', ...(lead.guestEmail ? {} : { guestEmail: customer.email }) } },
  );
  if (!claimed.modifiedCount) throw new ApiError(409, 'This lead is already booked');
  try {
    await booking.save();
  } catch (err) {
    await Lead.updateOne({ _id: lead._id, directBookingId: booking._id }, { $set: { directBookingId: null } });
    throw err;
  }
  await Quote.updateMany({ leadId: lead._id, status: 'pending' }, { status: 'declined' });
  await linkGuestLeadsToUser(customer._id, { email: customer.email });
  await appendBookingEvent({ bookingId: booking._id, type: 'status', message: 'Booking created in the CRM', meta: { price: subtotal }, createdBy: user.sub });
  await rebuildBookingSearchText(booking._id);
  const total = `₹${totalWithGst.toLocaleString('en-IN')}`;
  await log(user, lead._id, 'booking', `Deal booked for ${total} including GST`);
  await notifyAdmins({ title: 'A deal was booked in the CRM', body: `${lead.pickup} → ${lead.drop}, ${total}. Assign an operator in Bookings.`, type: 'booking', href: '/admin/bookings' }).catch(() => {});
  await createInAppNotification({ userId: customer._id, title: 'Your booking is ready', body: `${lead.pickup} → ${lead.drop}. Pay from My Bookings to confirm it.`, type: 'booking', href: '/customer/bookings' }).catch(() => {});
  return getLead(user, id);
};

/* ---------------- Dashboard and reports ---------------- */

const stageCounts = async (filter) => {
  const rows = await Lead.aggregate([{ $match: filter }, { $group: { _id: stageExpr, n: { $sum: 1 } } }]);
  const counts = Object.fromEntries([...LEAD_STAGES, 'won'].map((s) => [s, 0]));
  rows.forEach((r) => { counts[r._id] = r.n; });
  return counts;
};

export const dashboard = async (user) => {
  const scope = scopeOf(user);
  const due = { ...scope, ...NOT_BOOKED, 'crm.nextFollowUpAt': { $ne: null, $lte: endOfTodayIndia() } };
  const [stages, dueCount, followUps, unassigned, pipeline] = await Promise.all([
    stageCounts(scope),
    Lead.countDocuments(due),
    withPeople(Lead.find(due)).sort({ 'crm.nextFollowUpAt': 1 }).limit(8).lean(),
    isStaff(user) ? 0 : Lead.countDocuments({ 'crm.assignedTo': null, ...NOT_BOOKED, 'crm.stage': { $ne: 'lost' } }),
    Lead.aggregate([
      { $match: { ...scope, ...NOT_BOOKED, 'crm.stage': { $ne: 'lost' } } },
      { $group: { _id: null, value: { $sum: { $ifNull: ['$crm.dealValue', { $ifNull: ['$crm.budget', 0] }] } } } },
    ]),
  ]);
  return { stages, total: Object.values(stages).reduce((a, b) => a + b, 0), dueCount, followUps: followUps.map(toLead), unassigned, pipelineValue: pipeline[0]?.value || 0 };
};

/** Leads and bookings count for the person who holds the lead now; contacts count for whoever made them. */
export const report = async (user, query = {}) => {
  const range = between(query.from, query.to);
  const people = await User.find(isStaff(user) ? { _id: user.sub } : { role: 'staff' }).select('name designation blocked').sort({ name: 1 }).lean();
  const ids = people.map((p) => p._id);
  const [leads, contacts, deals] = await Promise.all([
    Lead.aggregate([{ $match: { 'crm.assignedTo': { $in: ids }, ...range } }, { $group: { _id: { who: '$crm.assignedTo', stage: stageExpr }, n: { $sum: 1 } } }]),
    CrmActivity.aggregate([{ $match: { userId: { $in: ids }, type: { $in: CONTACT_TYPES }, ...range } }, { $group: { _id: { who: '$userId', type: '$type' }, n: { $sum: 1 } } }]),
    Booking.aggregate([
      { $match: { rawStatus: { $ne: 'cancelled' }, ...range } },
      { $lookup: { from: Lead.collection.name, localField: 'leadId', foreignField: '_id', as: 'lead' } },
      { $match: { 'lead.crm.assignedTo': { $in: ids } } },
      { $group: { _id: { $first: '$lead.crm.assignedTo' }, n: { $sum: 1 }, value: { $sum: '$totalWithGst' }, paid: { $sum: '$amountPaid' } } },
    ]),
  ]);
  const rows = people.map((p) => {
    const mine = (list) => list.filter((r) => String(r._id.who) === String(p._id));
    const stages = Object.fromEntries([...LEAD_STAGES, 'won'].map((s) => [s, mine(leads).find((r) => r._id.stage === s)?.n || 0]));
    const activity = Object.fromEntries(CONTACT_TYPES.map((t) => [t, mine(contacts).find((r) => r._id.type === t)?.n || 0]));
    const deal = deals.find((d) => String(d._id) === String(p._id));
    const total = Object.values(stages).reduce((a, b) => a + b, 0);
    return {
      id: String(p._id), name: p.name, designation: p.designation || '', blocked: !!p.blocked, leads: total, stages, activity,
      bookings: deal?.n || 0, bookedValue: deal?.value || 0, paidValue: deal?.paid || 0, conversion: total ? Math.round((stages.won / total) * 1000) / 10 : 0,
    };
  });
  return { rows };
};

/* ---------------- Customers (owner only) ---------------- */

/** Customers with an account and people who only sent a request, in one list. Guests are grouped by phone, or email without a phone. */
export const listCustomers = async (query = {}) => {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 25 });
  const digits = { $reduce: { input: { $regexFindAll: { input: { $ifNull: ['$guestPhone', ''] }, regex: /\d/ } }, initialValue: '', in: { $concat: ['$$value', '$$this.match'] } } };
  const last10 = { $cond: [{ $gt: [{ $strLenCP: '$digits' }, 10] }, { $substrCP: ['$digits', { $subtract: [{ $strLenCP: '$digits' }, 10] }, 10] }, '$digits'] };
  const guests = [
    { $match: { customerId: null, companyId: null, $or: [{ guestPhone: { $nin: ['', null] } }, { guestEmail: { $nin: ['', null] } }] } },
    { $sort: { createdAt: -1 } },
    { $addFields: { digits } },
    { $addFields: { key: { $cond: [{ $gt: ['$digits', ''] }, last10, '$guestEmail'] } } },
    { $group: { _id: '$key', name: { $first: '$guestName' }, email: { $max: '$guestEmail' }, phone: { $first: '$guestPhone' }, since: { $min: '$createdAt' }, leads: { $sum: 1 }, lastLeadAt: { $max: '$createdAt' } } },
    { $project: { _id: 0, key: '$_id', kind: 'guest', name: 1, email: 1, phone: 1, since: 1, leads: 1, lastLeadAt: 1 } },
  ];
  const q = String(query.q || '').trim();
  const re = q && new RegExp(escapeRegex(q), 'i');
  const accounts = [{ $match: { role: 'customer' } }, { $project: { _id: 0, key: { $toString: '$_id' }, kind: 'account', name: 1, email: 1, phone: 1, since: '$createdAt', blocked: 1 } }];
  const union = { $unionWith: { coll: Lead.collection.name, pipeline: guests } };
  const source = query.kind === 'account' ? accounts : query.kind === 'guest' ? [{ $match: { _id: null } }, union] : [...accounts, union];
  const [result] = await User.aggregate([
    ...source,
    ...(re ? [{ $match: { $or: [{ name: re }, { email: re }, { phone: re }] } }] : []),
    { $sort: { since: -1, key: 1 } },
    { $facet: { items: [{ $skip: skip }, { $limit: limit }], count: [{ $count: 'n' }] } },
  ]);
  const ids = result.items.filter((i) => i.kind === 'account').map((i) => oid(i.key));
  const [leads, bookings] = await Promise.all([
    Lead.aggregate([{ $match: { customerId: { $in: ids } } }, { $group: { _id: '$customerId', n: { $sum: 1 }, last: { $max: '$createdAt' } } }]),
    Booking.aggregate([{ $match: { customerId: { $in: ids }, rawStatus: { $ne: 'cancelled' } } }, { $group: { _id: '$customerId', n: { $sum: 1 }, value: { $sum: '$totalWithGst' }, paid: { $sum: '$amountPaid' } } }]),
  ]);
  const items = result.items.map((i) => {
    const l = leads.find((x) => String(x._id) === i.key);
    const b = bookings.find((x) => String(x._id) === i.key);
    return {
      key: i.key, kind: i.kind, name: i.name || 'Guest', email: i.email || '', phone: i.phone || '', since: i.since, blocked: !!i.blocked,
      leads: i.leads ?? l?.n ?? 0, lastLeadAt: i.lastLeadAt ?? l?.last ?? null, bookings: b?.n || 0, bookedValue: b?.value || 0, paidValue: b?.paid || 0,
    };
  });
  return paginatedResult({ items, total: result.count[0]?.n || 0, page, limit });
};
