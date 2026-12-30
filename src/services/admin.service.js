import { Booking } from '../models/Booking.js';
import { Vendor } from '../models/Vendor.js';
import { User } from '../models/User.js';
import { Payment } from '../models/Payment.js';
import { Cms } from '../models/Cms.js';
import { Setting } from '../models/Setting.js';
import { NotificationLog } from '../models/NotificationLog.js';
import { Lead } from '../models/Lead.js';
import { Quote } from '../models/Quote.js';
import { Bus } from '../models/Bus.js';
import { Invoice } from '../models/Invoice.js';
import { ApiError } from '../utils/ApiError.js';
import { escapeRegex } from '../utils/escapeRegex.js';
import { formatInr, displayStatusFromRaw } from '../utils/formatters.js';
import { normalizeWhatsapp } from '../utils/phone.js';
import { optionalPage, pageInfo, parsePagination } from '../utils/pagination.js';

const searchFor = (q) => new RegExp(escapeRegex(String(q).trim()), 'i');

/** Finds bookings by customer, phone, email, place, vehicle, operator or the short booking number shown in admin. */
const bookingSearch = async (q) => {
  const rx = searchFor(q);
  const term = String(q).trim().replace(/^(LBR|PAY)-/i, '');
  const [leads, users, vendors] = await Promise.all([
    Lead.distinct('_id', { $or: ['guestName', 'guestPhone', 'guestEmail', 'pickup', 'drop', 'busType'].map((k) => ({ [k]: rx })) }),
    User.distinct('_id', { $or: ['name', 'email', 'phone'].map((k) => ({ [k]: rx })) }),
    Vendor.distinct('_id', { companyName: rx }),
  ]);
  return [
    { searchText: rx },
    { leadId: { $in: leads } },
    { customerId: { $in: users } },
    { vendorId: { $in: vendors } },
    ...(/^[a-f0-9]{6,24}$/i.test(term)
      ? [{ $expr: { $regexMatch: { input: { $toString: '$_id' }, regex: `${term.toLowerCase()}$` } } }]
      : []),
  ];
};

/** A plain date from the filter means that whole day in India. */
const dayRange = (from, to) => ({
  ...(from ? { $gte: new Date(/^\d{4}-\d{2}-\d{2}$/.test(from) ? `${from}T00:00:00+05:30` : from) } : {}),
  ...(to ? { $lte: new Date(/^\d{4}-\d{2}-\d{2}$/.test(to) ? `${to}T23:59:59.999+05:30` : to) } : {}),
});

const PAID_IN_FULL = { $gte: ['$amountPaid', { $subtract: ['$totalWithGst', 0.01] }] };
const PAYMENT_FILTER = {
  unpaid: { $expr: { $and: [{ $lte: ['$amountPaid', 0] }, { $not: [PAID_IN_FULL] }] } },
  partial: { $expr: { $and: [{ $gt: ['$amountPaid', 0] }, { $not: [PAID_IN_FULL] }] } },
  paid: { $expr: PAID_IN_FULL },
};

const vendorCommissionAmount = (subtotal, pct) => (Number(subtotal) * Number(pct || 10)) / 100;
const vendorNetAfterCommission = (subtotal, pct) => Number(subtotal) - vendorCommissionAmount(subtotal, pct);

const paymentLabel = (b) => {
  const paid = Number(b.amountPaid || 0);
  const total = Number(b.totalWithGst || 0);
  if (paid >= total - 0.01) return 'Paid in full';
  if (paid > 0) return 'Partial';
  return 'Unpaid';
};

export const getStats = async () => {
  const settings = await Setting.findOne().sort({ createdAt: -1 }).lean();
  const commissionPct = settings?.vendorCommissionPercentage ?? 10;
  const [totalUsers, activeVendors, sums, buses, totalRequests] = await Promise.all([
    User.countDocuments({ role: 'customer' }),
    Vendor.countDocuments({ status: 'active' }),
    Booking.aggregate([{ $group: { _id: null, n: { $sum: 1 }, total: { $sum: '$totalWithGst' }, subtotal: { $sum: '$subtotal' } } }]),
    Bus.countDocuments(),
    Lead.countDocuments(),
  ]);
  const { n: totalBookings = 0, total: revenue = 0, subtotal = 0 } = sums[0] || {};
  const commission = vendorCommissionAmount(subtotal, commissionPct);
  return {
    totalUsers,
    activeVendors,
    totalBookings,
    totalRequests,
    totalBuses: buses,
    revenueDisplay: formatInr(revenue),
    commissionDisplay: formatInr(commission),
    commissionPercent: commissionPct,
    gstEnabled: settings?.gstEnabled !== false,
  };
};

export const listBookings = async (query = {}) => {
  const settings = await Setting.findOne().sort({ createdAt: -1 }).lean();
  const commissionPct = settings?.vendorCommissionPercentage ?? 10;
  const filter = {};
  if (PAYMENT_FILTER[query.paymentStatus]) Object.assign(filter, PAYMENT_FILTER[query.paymentStatus]);
  if (query.vendorId) filter.vendorId = query.vendorId;
  if (query.customerId) filter.customerId = query.customerId;
  if (query.companyId) filter.companyId = query.companyId;
  if (query.from || query.to) filter.createdAt = dayRange(query.from, query.to);
  if (String(query.q || '').trim()) filter.$or = await bookingSearch(query.q);
  // Counted before the status filter, so every status tab keeps its own number.
  const byStatus = await Booking.aggregate([{ $match: Booking.find(filter).cast(Booking) }, { $group: { _id: '$rawStatus', n: { $sum: 1 } } }]);
  const counts = Object.fromEntries(byStatus.map((r) => [r._id, r.n]));
  if (query.status) filter.rawStatus = query.status;
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 25 });
  const [rows, total] = await Promise.all([
    Booking.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('leadId')
      .populate('vendorId', 'companyName')
      .populate('customerId', 'name email phone')
      .populate('companyId', 'companyName')
      .lean(),
    Booking.countDocuments(filter),
  ]);
  const mapped = rows.map((b) => {
    const lead = b.leadId || {};
    const vendor = b.vendorId || {};
    const customer = b.customerId;
    const payStatus = paymentLabel(b);
    return {
      id: String(b._id),
      customer: (typeof customer === 'object' && customer?.name) || lead.guestName || 'Guest',
      customerEmail: (typeof customer === 'object' && customer?.email) || lead.guestEmail || '',
      customerPhone: (typeof customer === 'object' && customer?.phone) || lead.guestPhone || '',
      vendor: vendor.companyName || 'Not assigned',
      source: b.source || 'quote',
      vendorId: vendor._id ? String(vendor._id) : undefined,
      company: b.companyId?.companyName || null,
      companyId: b.companyId?._id ? String(b.companyId._id) : b.companyId ? String(b.companyId) : null,
      vehicle: lead.busType || '',
      route: `${lead.pickup || ''} → ${lead.drop || ''}`,
      amount: formatInr(b.totalWithGst),
      subtotal: formatInr(b.subtotal),
      gstAmount: formatInr(b.gstAmount),
      totalWithGst: formatInr(b.totalWithGst),
      paid: formatInr(b.amountPaid),
      due: formatInr(Math.max(0, Number(b.totalWithGst || 0) - Number(b.amountPaid || 0))),
      journeyDate: lead.journeyDate || '',
      journeyTime: lead.journeyTime || '',
      passengers: lead.passengers || null,
      paymentType: b.paymentType,
      paymentStatus: payStatus,
      status: b.rawStatus,
      date: b.createdAt ? new Date(b.createdAt).toLocaleDateString('en-IN') : '—',
      payoutStatus: b.payoutStatus === 'paid' ? 'Paid' : b.payoutStatus === 'held' ? 'On hold' : b.payoutStatus,
      commissionDeducted: formatInr(b.commissionDeducted || vendorCommissionAmount(b.subtotal, commissionPct)),
      vendorPayout: formatInr(b.payoutAmount || vendorNetAfterCommission(b.subtotal, commissionPct)),
    };
  });
  return { total, page, limit, counts, pagination: pageInfo({ total, page, limit }), bookings: mapped };
};

export const getBookingDetail = async (id) => {
  const booking = await Booking.findById(id)
    .populate('leadId')
    .populate('quoteId')
    .populate('customerId', 'name email phone role')
    .populate('vendorId')
    .populate('companyId')
    .populate('assignedBusId')
    .lean();
  if (!booking) throw new ApiError(404, 'Booking not found');
  const { BookingEvent } = await import('../models/BookingEvent.js');
  const { Payment } = await import('../models/Payment.js');
  const { VendorPayout } = await import('../models/VendorPayout.js');
  const { Invoice } = await import('../models/Invoice.js');
  const [events, payments, payouts, invoice] = await Promise.all([
    BookingEvent.find({ bookingId: id }).sort({ createdAt: 1 }).lean(),
    Payment.find({ bookingId: id }).sort({ createdAt: -1 }).lean(),
    VendorPayout.find({ bookingIds: id }).sort({ createdAt: -1 }).lean(),
    Invoice.findOne({ bookingId: id }).lean(),
  ]);
  const lead = booking.leadId || {};
  const vendor = booking.vendorId || {};
  const customer = booking.customerId || {};
  const company = booking.companyId || null;
  const bus = booking.assignedBusId || null;
  return {
    booking: {
      id: String(booking._id),
      rawStatus: booking.rawStatus,
      displayStatus: booking.displayStatus || displayStatusFromRaw(booking.rawStatus),
      paymentStatus: paymentLabel(booking),
      paymentType: booking.paymentType,
      subtotal: booking.subtotal,
      gstAmount: booking.gstAmount,
      totalWithGst: booking.totalWithGst,
      amountPaid: booking.amountPaid,
      advanceRequired: booking.advanceRequired,
      payoutStatus: booking.payoutStatus,
      payoutAmount: booking.payoutAmount,
      commissionDeducted: booking.commissionDeducted,
      couponCode: booking.couponCode,
      discountAmount: booking.discountAmount,
      driver: booking.driver || {},
      createdAt: booking.createdAt,
    },
    lead,
    quote: booking.quoteId || null,
    customer: customer._id
      ? { id: String(customer._id), name: customer.name, email: customer.email, phone: customer.phone, role: customer.role }
      : null,
    vendor: vendor._id
      ? {
          id: String(vendor._id),
          companyName: vendor.companyName,
          phone: vendor.phone,
          email: vendor.email,
          city: vendor.city,
        }
      : null,
    company: company
      ? { id: String(company._id), companyName: company.companyName, gstin: company.gstin, email: company.email }
      : null,
    bus: bus
      ? { id: String(bus._id), name: bus.name, registrationNumber: bus.registrationNumber, type: bus.type }
      : null,
    payments: payments.map((p) => ({
      id: String(p._id),
      amount: p.amountPaise / 100,
      status: p.status,
      purpose: p.purpose,
      razorpayPaymentId: p.razorpayPaymentId,
      createdAt: p.createdAt,
    })),
    events: events.map((e) => ({
      id: String(e._id),
      type: e.type,
      message: e.message,
      meta: e.meta,
      createdAt: e.createdAt,
    })),
    payouts: payouts.map((p) => ({
      id: String(p._id),
      status: p.status,
      amountRequested: p.amountRequested,
      amountApproved: p.amountApproved,
      transactionId: p.transactionId,
    })),
    invoice: invoice
      ? { id: String(invoice._id), number: invoice.number, status: invoice.status, total: invoice.total }
      : null,
  };
};

/** Direct online bookings arrive without an operator; the admin gives the trip to one here. */
const assignOperator = async (booking, vendorId, adminUserId) => {
  if (booking.source === 'quote') throw new ApiError(400, 'This booking came from an operator quote, so its operator cannot be changed');
  if (['completed', 'cancelled'].includes(booking.rawStatus)) throw new ApiError(400, 'This booking is already closed');
  const vendor = await Vendor.findById(vendorId).populate('userId', 'email');
  if (!vendor || vendor.status !== 'active') throw new ApiError(400, 'Choose an active operator');
  const changed = String(booking.vendorId) !== String(vendor._id);
  if (!changed) return;
  booking.vendorId = vendor._id;
  booking.assignedBusId = null;
  booking.driver = {};
  await booking.save();
  const { appendBookingEvent, rebuildBookingSearchText } = await import('./bookingLifecycle.service.js');
  const { notifyChannels } = await import('./notify.service.js');
  await Invoice.updateOne({ bookingId: booking._id }, { vendorId: vendor._id });
  await appendBookingEvent({ bookingId: booking._id, type: 'assignment', message: `Operator assigned: ${vendor.companyName}`, meta: { vendorId: String(vendor._id) }, createdBy: adminUserId });
  await rebuildBookingSearchText(booking._id);
  if (vendor.userId) {
    await notifyChannels({
      userId: vendor.userId._id,
      email: vendor.userId.email,
      subject: 'New trip assigned to you',
      body: `A confirmed trip (LBR-${String(booking._id).slice(-8).toUpperCase()}) was assigned to ${vendor.companyName}. Open Bookings in your vendor panel to add the bus and driver.`,
      type: 'booking',
      href: '/vendor/bookings',
      recipientType: 'vendor',
    });
  }
};

export const updateBooking = async (id, payload, adminUserId = null) => {
  const booking = await Booking.findById(id);
  if (!booking) throw new ApiError(404, 'Booking not found');
  const { applyBookingStatusChange, appendBookingEvent, notifyBookingConfirmed, rebuildBookingSearchText } = await import(
    './bookingLifecycle.service.js'
  );
  if (payload.vendorId) await assignOperator(booking, payload.vendorId, adminUserId);
  if (['on_trip', 'completed'].includes(payload.status) && !booking.vendorId) {
    throw new ApiError(400, 'Assign an operator to this booking first');
  }
  if (payload.status) {
    const newlyConfirmed = payload.status === 'confirmed' && booking.rawStatus === 'pending_payment';
    await applyBookingStatusChange(booking, payload.status, { userId: adminUserId });
    if (newlyConfirmed) await notifyBookingConfirmed(booking).catch(() => {});
  }
  if (payload.driver) {
    booking.driver = {
      name: payload.driver.name ?? booking.driver?.name ?? '',
      phone: payload.driver.phone ?? booking.driver?.phone ?? '',
      license: payload.driver.license ?? booking.driver?.license ?? '',
    };
    await booking.save();
    await appendBookingEvent({
      bookingId: booking._id,
      type: 'driver',
      message: `Driver updated: ${booking.driver.name || '—'} (${booking.driver.phone || '—'})`,
      meta: booking.driver,
      createdBy: adminUserId,
    });
    await rebuildBookingSearchText(booking._id);
  }
  if (payload.assignedBusId) {
    booking.assignedBusId = payload.assignedBusId;
    await booking.save();
    await appendBookingEvent({
      bookingId: booking._id,
      type: 'assignment',
      message: `Bus assigned: ${payload.assignedBusId}`,
      meta: { assignedBusId: payload.assignedBusId },
      createdBy: adminUserId,
    });
    await rebuildBookingSearchText(booking._id);
  }
  return { ok: true };
};

export const payoutOverride = async (id, body) => {
  const booking = await Booking.findById(id);
  if (!booking) throw new ApiError(404, 'Booking not found');
  if (body.action === 'hold') {
    booking.payoutOverride = true;
    booking.payoutStatus = 'held';
  } else {
    booking.payoutOverride = false;
    if (booking.rawStatus === 'completed') booking.payoutStatus = 'ready';
  }
  await booking.save();
  return { ok: true };
};

export const listVendors = async (query = {}) => {
  const filter = query.status ? { status: query.status } : {};
  if (String(query.q || '').trim()) {
    const rx = searchFor(query.q);
    const owners = await User.distinct('_id', { role: 'vendor', $or: ['name', 'email', 'phone'].map((k) => ({ [k]: rx })) });
    filter.$or = [...['companyName', 'ownerName', 'city', 'state', 'phone', 'email'].map((k) => ({ [k]: rx })), { userId: { $in: owners } }];
  }
  const { page, limit, skip } = optionalPage(query);
  const [vendors, total] = await Promise.all([
    Vendor.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('userId', 'name email phone').lean(),
    Vendor.countDocuments(filter),
  ]);
  const busCounts = await Bus.aggregate([{ $group: { _id: '$vendorId', n: { $sum: 1 }, pending: { $sum: { $cond: [{ $eq: ['$approvalStatus', 'pending'] }, 1, 0] } } } }]);
  const busMap = Object.fromEntries(busCounts.map((b) => [String(b._id), b]));
  return {
    pagination: pageInfo({ total, page, limit }),
    vendors: vendors.map((v) => {
      const bc = busMap[String(v._id)] || { n: 0, pending: 0 };
      const statusLabel =
        v.status === 'active'
          ? 'Active'
          : v.status === 'blocked'
            ? 'Blocked'
            : v.status === 'suspended'
              ? 'Suspended'
              : v.status === 'rejected'
                ? 'Rejected'
                : 'Pending';
      return {
        id: String(v._id),
        name: v.companyName,
        owner: v.ownerName || v.userId?.name || '—',
        email: v.userId?.email || '',
        phone: v.userId?.phone || '',
        city: v.city || '—',
        state: v.state || '',
        businessType: v.businessType || '',
        buses: bc.n || v.fleetSize || 0,
        pendingFleet: bc.pending || 0,
        documentsStatus: v.documentsStatus || 'incomplete',
        walletBalance: v.walletBalance || 0,
        registrationStep: v.registrationStep || 1,
        kyc:
          v.status === 'active'
            ? 'Approved'
            : v.status === 'pending'
              ? 'Pending'
              : v.status === 'suspended'
                ? 'Suspended'
                : 'Rejected',
        status: statusLabel,
        rawStatus: v.status,
        createdAt: v.createdAt,
      };
    }),
  };
};

export const updateVendor = async (id, payload, adminUser) => {
  const Portal = await import('./vendorPortal.service.js');
  return Portal.adminUpdateVendorStatus(id, payload, adminUser);
};

export const getVendorDetail = async (id) => {
  const Portal = await import('./vendorPortal.service.js');
  return Portal.adminGetVendorDetail(id);
};

export const listUsers = async (query = {}) => {
  const filter = { role: 'customer' };
  if (query.status === 'blocked') filter.blocked = true;
  if (query.status === 'active') filter.blocked = { $ne: true };
  if (String(query.q || '').trim()) {
    const rx = searchFor(query.q);
    filter.$or = ['name', 'email', 'phone'].map((k) => ({ [k]: rx }));
  }
  const { page, limit, skip } = optionalPage(query);
  const [users, total] = await Promise.all([
    User.find(filter).select('-passwordHash').sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    User.countDocuments(filter),
  ]);
  const owned = await Booking.aggregate([
    { $match: { customerId: { $in: users.map((u) => u._id) } } },
    { $group: { _id: '$customerId', n: { $sum: 1 }, spent: { $sum: '$amountPaid' } } },
  ]);
  const byUser = new Map(owned.map((r) => [String(r._id), r]));
  return {
    pagination: pageInfo({ total, page, limit }),
    users: users.map((u) => ({
      id: String(u._id),
      name: u.name,
      email: u.email,
      phone: u.phone,
      blocked: !!u.blocked,
      joined: u.createdAt ? new Date(u.createdAt).toLocaleDateString('en-IN') : '—',
      status: u.blocked ? 'Blocked' : 'Active',
      bookings: byUser.get(String(u._id))?.n || 0,
      paid: formatInr(byUser.get(String(u._id))?.spent || 0),
    })),
  };
};

export const updateUser = async (id, payload) => {
  const user = await User.findById(id);
  if (!user) throw new ApiError(404, 'User not found');
  if (typeof payload.blocked === 'boolean') user.blocked = payload.blocked;
  await user.save();
  return { ok: true };
};

const payRowId = (bookingId) => `PAY-${String(bookingId).replace(/-/g, '').slice(-8).toUpperCase()}`;

const payoutStatusDisplay = (s) => {
  const m = { pending: 'Pending', ready: 'Pending', paid: 'Paid', held: 'On hold', refunded: 'Refunded' };
  return m[s] || s;
};

export const listPayments = async (query = {}) => {
  const filter = {};
  if (String(query.q || '').trim()) filter.$or = await bookingSearch(query.q);
  const byStatus = await Booking.aggregate([{ $match: Booking.find(filter).cast(Booking) }, { $group: { _id: '$payoutStatus', n: { $sum: 1 } } }]);
  const counts = { total: 0 };
  for (const r of byStatus) {
    counts[r._id] = r.n;
    counts.total += r.n;
  }
  if (query.status) filter.payoutStatus = query.status === 'pending' ? { $in: ['pending', 'ready'] } : query.status;
  const { page, limit, skip } = optionalPage(query);
  const [bookings, total] = await Promise.all([
    Booking.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit)
      .populate('vendorId', 'companyName').populate('customerId', 'name').populate('leadId', 'guestName').lean(),
    Booking.countDocuments(filter),
  ]);
  const onlinePaid = await Payment.aggregate([
    { $match: { status: 'paid', razorpayPaymentId: { $ne: '' }, bookingId: { $in: bookings.map((b) => b._id) } } },
    { $group: { _id: '$bookingId', paise: { $sum: { $subtract: ['$amountPaise', { $ifNull: ['$refundedPaise', 0] }] } } } },
  ]);
  const refundableByBooking = new Map(onlinePaid.map((r) => [String(r._id), r.paise / 100]));
  const settings = await Setting.findOne().sort({ createdAt: -1 }).lean();
  const commissionPct = settings?.vendorCommissionPercentage ?? 10;
  return {
    counts,
    pagination: pageInfo({ total, page, limit }),
    payments: bookings.map((b) => ({
      id: payRowId(b._id),
      customer: b.customerId?.name || b.leadId?.guestName || 'Guest',
      booking: String(b._id).slice(-8),
      vendor: b.vendorId?.companyName || 'Not assigned',
      amount: formatInr(b.totalWithGst),
      commission: formatInr(vendorCommissionAmount(b.subtotal, commissionPct)),
      payout: formatInr(vendorNetAfterCommission(b.subtotal, commissionPct)),
      status: payoutStatusDisplay(b.payoutStatus),
      paid: formatInr(b.amountPaid),
      refunded: formatInr(b.amountRefunded),
      refundableAmount: refundableByBooking.get(String(b._id)) || 0,
      date: b.updatedAt ? new Date(b.updatedAt).toLocaleDateString('en-IN') : '—',
      bookingId: String(b._id),
    })),
  };
};

export const refundPayment = async (bookingId, { amount = null } = {}, adminUserId = null) => {
  const { refundBooking } = await import('./payment.service.js');
  const result = await refundBooking(bookingId, { amount, adminUserId });
  const { writeAudit } = await import('./audit.service.js');
  await writeAudit({
    actorId: adminUserId,
    actorRole: 'admin',
    action: 'payment.refund',
    entityType: 'Booking',
    entityId: String(bookingId),
    message: `Refunded ₹${result.refunded.toFixed(2)}`,
    meta: result,
  });
  return result;
};

export const listCms = async () => {
  const items = await Cms.find().sort({ createdAt: -1 }).lean();
  return {
    items: items.map((i) => ({
      ...i,
      id: String(i._id),
      status: i.status === 'Published' || i.status === 'published' ? 'published' : i.status,
    })),
  };
};
export const createCms = async (payload) => Cms.create(payload);
export const updateCms = async (id, payload) => {
  const cms = await Cms.findByIdAndUpdate(id, payload, { new: true });
  if (!cms) throw new ApiError(404, 'CMS row not found');
  return cms;
};
export const deleteCms = async (id) => {
  const cms = await Cms.findById(id);
  if (!cms) throw new ApiError(404, 'CMS row not found');
  await cms.deleteOne();
  return { ok: true };
};

const mapSettingToDto = (s) => ({
  siteName: s.companyName || 'Luxury Bus Rental',
  legalName: s.companyName || '',
  about: s.about || '',
  operatingLocations: s.operatingLocations || '',
  contactPhone: s.contactPhone || '',
  whatsappNumber: s.whatsappNumber || '',
  contactEmail: s.contactEmail || '',
  gstNumber: s.gstNumber || '',
  gstEnabled: s.gstEnabled !== false,
  gstPercentage: s.gstPercentage ?? 18,
  commissionPercent: s.vendorCommissionPercentage ?? 10,
  quoteWindowHours: s.quoteWindowHours ?? 24,
  payoutType: s.payoutMode || 'automatic',
  payoutTrigger: s.payoutTrigger || 'completion',
  instantBookingEnabled: s.instantBookingEnabled !== false,
  advancePercent: s.advancePercent ?? 30,
});

export const getSettings = async () => {
  let settings = await Setting.findOne().sort({ createdAt: -1 });
  if (!settings) settings = await Setting.create({});
  return mapSettingToDto(settings);
};

/** Contact details the public website reads on every visit, so admin changes show without a new deploy. */
export const publicContact = async () => {
  const s = await Setting.findOne().sort({ createdAt: -1 }).select('whatsappNumber').lean();
  return { whatsappNumber: s?.whatsappNumber || '' };
};

export const updateSettings = async (payload) => {
  let settings = await Setting.findOne().sort({ createdAt: -1 });
  if (!settings) settings = new Setting({});
  const p = { ...payload };
  if (p.commissionPercent != null) {
    settings.vendorCommissionPercentage = Number(p.commissionPercent);
    delete p.commissionPercent;
  }
  if (p.name != null || p.legalName != null) {
    settings.companyName = p.name || p.legalName || settings.companyName;
    delete p.name;
    delete p.legalName;
  }
  if (p.operatingLocations != null) settings.operatingLocations = p.operatingLocations;
  if (p.about != null) settings.about = p.about;
  if (p.contactPhone != null) settings.contactPhone = p.contactPhone;
  if (p.whatsappNumber != null) settings.whatsappNumber = normalizeWhatsapp(p.whatsappNumber);
  if (p.contactEmail != null) settings.contactEmail = p.contactEmail;
  if (p.gstNumber != null) settings.gstNumber = p.gstNumber;
  if (p.gstEnabled != null) settings.gstEnabled = p.gstEnabled;
  if (p.gstPercentage != null) settings.gstPercentage = Number(p.gstPercentage);
  if (p.quoteWindowHours != null) settings.quoteWindowHours = Number(p.quoteWindowHours);
  if (p.payoutType != null) settings.payoutMode = p.payoutType;
  if (p.payoutTrigger != null) settings.payoutTrigger = p.payoutTrigger;
  if (typeof p.instantBookingEnabled === 'boolean') settings.instantBookingEnabled = p.instantBookingEnabled;
  if (p.advancePercent != null) settings.advancePercent = Number(p.advancePercent);
  await settings.save();
  return mapSettingToDto(settings);
};

export const listNotificationLogs = async (query = {}) => {
  const { page, limit, skip } = optionalPage(query);
  const [logs, total] = await Promise.all([
    NotificationLog.find().sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    NotificationLog.countDocuments(),
  ]);
  return {
    pagination: pageInfo({ total, page, limit }),
    logs: logs.map((l) => ({
      id: String(l._id),
      channel: l.channel || '',
      subject: l.subject || '',
      body: l.body || l.message || '',
      audience: l.audience || '',
      date: l.createdAt ? new Date(l.createdAt).toLocaleDateString('en-IN') : '—',
    })),
  };
};

export const sendNotification = async (payload) => {
  const subject = payload.subject || '';
  const body = payload.body || '';
  const audience = payload.audience || 'all';
  const { notifyChannels } = await import('./notify.service.js');
  const { sendEmail } = await import('../integrations/mailer.js');

  let recipients = [];
  if (audience === 'customers' || audience === 'all') {
    recipients = recipients.concat(await User.find({ role: 'customer', blocked: { $ne: true } }).select('email phone _id role').lean());
  }
  if (audience === 'vendors' || audience === 'all') {
    const vendorUsers = await User.find({ role: 'vendor', blocked: { $ne: true } }).select('email phone _id role').lean();
    recipients = recipients.concat(vendorUsers);
  }
  if (audience === 'b2b') {
    recipients = recipients.concat(await User.find({ role: 'b2b', blocked: { $ne: true } }).select('email phone _id role').lean());
  }
  if (payload.to) {
    recipients = [{ email: payload.to, phone: payload.phone || '', _id: payload.userId || null, role: payload.role || '' }];
  }

  let sent = 0;
  for (const r of recipients.slice(0, 500)) {
    if (!r.email) continue;
    const result = await sendEmail({ to: r.email, subject, text: body });
    if (result.sent) sent += 1;
    // Vendors must not receive in-app notifications (they can expose customer booking details).
    if (r._id && r.role !== 'vendor') {
      await notifyChannels({
        userId: r._id,
        email: '',
        subject,
        body,
        channels: ['inapp'],
        type: 'system',
      });
    }
  }

  const log = await NotificationLog.create({
    channel: 'email',
    subject,
    body,
    audience,
    message: body || subject,
    status: sent > 0 ? 'sent' : 'queued',
  });
  const { writeAudit } = await import('./audit.service.js');
  await writeAudit({
    action: 'notification.send',
    entityType: 'NotificationLog',
    entityId: String(log._id),
    message: `Broadcast email to ${audience} (${sent} delivered)`,
    meta: { sent, audience, channel: 'email' },
  });
  return { ok: true, id: String(log._id), sent };
};

export const listQuotes = async (query = {}) => {
  const filter = query.status ? { status: query.status } : {};
  if (String(query.q || '').trim()) {
    const rx = searchFor(query.q);
    const [leads, vendors] = await Promise.all([
      Lead.distinct('_id', { $or: ['guestName', 'guestPhone', 'pickup', 'drop'].map((k) => ({ [k]: rx })) }),
      Vendor.distinct('_id', { companyName: rx }),
    ]);
    filter.$or = [{ leadId: { $in: leads } }, { vendorId: { $in: vendors } }];
  }
  const { page, limit, skip } = optionalPage(query);
  const [quotes, total] = await Promise.all([
    Quote.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit)
      .populate('leadId', 'pickup drop guestName guestPhone journeyDate').populate('vendorId', 'companyName').lean(),
    Quote.countDocuments(filter),
  ]);
  return {
    pagination: pageInfo({ total, page, limit }),
    quotes: quotes.map((q) => ({
      id: String(q._id),
      vendor: q.vendorId?.companyName || 'Vendor',
      route: q.leadId ? `${q.leadId.pickup} → ${q.leadId.drop}` : '—',
      amount: formatInr(q.amount),
      status: q.status,
      customer: q.leadId?.guestName || 'Guest',
      phone: q.leadId?.guestPhone || '',
      journeyDate: q.leadId?.journeyDate || '',
      inclusions: q.inclusions || '',
      terms: q.terms || '',
      sentAt: q.createdAt,
    })),
  };
};

/** Every trip request with the quotations it received, newest first. */
export const listLeads = async ({ q = '', status = '', page = 1, limit = 25 } = {}) => {
  const filter = {};
  if (status === 'waiting' || status === 'quoted') {
    Object.assign(filter, { acceptedQuoteId: null, directBookingId: null });
    const quoted = await Quote.distinct('leadId');
    filter._id = status === 'quoted' ? { $in: quoted } : { $nin: quoted };
  } else if (status === 'booked') {
    filter.$and = [{ $or: [{ acceptedQuoteId: { $ne: null } }, { directBookingId: { $ne: null } }] }];
  }
  if (String(q).trim()) {
    const re = new RegExp(escapeRegex(String(q).trim()), 'i');
    filter.$or = ['guestName', 'guestPhone', 'guestEmail', 'pickup', 'drop'].map((key) => ({ [key]: re }));
  }
  const size = Math.min(100, Math.max(1, Number(limit) || 25));
  const current = Math.max(1, Number(page) || 1);
  const [rows, total] = await Promise.all([
    Lead.find(filter).sort({ createdAt: -1 }).skip((current - 1) * size).limit(size)
      .populate('customerId', 'name email phone').populate('companyId', 'companyName').lean(),
    Lead.countDocuments(filter),
  ]);
  const ids = rows.map((l) => l._id);
  const [quotes, bookings] = await Promise.all([
    Quote.find({ leadId: { $in: ids } }).sort({ amount: 1 }).populate('vendorId', 'companyName').lean(),
    Booking.find({ leadId: { $in: ids } }).select('leadId rawStatus').lean(),
  ]);
  return {
    total,
    page: current,
    pages: Math.max(1, Math.ceil(total / size)),
    pagination: pageInfo({ total, page: current, limit: size }),
    leads: rows.map((l) => {
      const own = quotes.filter((x) => String(x.leadId) === String(l._id));
      const booking = bookings.find((b) => String(b.leadId) === String(l._id));
      return {
        id: String(l._id),
        customer: l.guestName || l.customerId?.name || 'Guest',
        phone: l.guestPhone || l.customerId?.phone || '',
        email: l.guestEmail || l.customerId?.email || '',
        company: l.companyId?.companyName || '',
        from: l.pickup,
        to: l.drop,
        date: l.journeyDate,
        time: l.journeyTime,
        returnDate: l.returnDate || '',
        passengers: l.passengers,
        bus: l.busType || '',
        purpose: l.purpose || '',
        notes: l.notes || '',
        source: l.source || 'form',
        receivedAt: l.createdAt,
        status: booking ? displayStatusFromRaw(booking.rawStatus) : own.length ? 'Quotes received' : 'Waiting for quotes',
        bookingId: booking ? String(booking._id) : null,
        quotes: own.map((x) => ({
          id: String(x._id),
          vendor: x.vendorId?.companyName || 'Vendor',
          amount: formatInr(x.amount),
          inclusions: x.inclusions || '',
          terms: x.terms || '',
          status: x.status,
        })),
      };
    }),
  };
};
