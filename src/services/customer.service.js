import { Booking } from '../models/Booking.js';
import { Quote } from '../models/Quote.js';
import { Review } from '../models/Review.js';
import { Lead } from '../models/Lead.js';
import { User } from '../models/User.js';
import { Vendor } from '../models/Vendor.js';
import { Setting } from '../models/Setting.js';
import { Invoice } from '../models/Invoice.js';
import { ApiError } from '../utils/ApiError.js';
import { formatInr, displayStatusFromRaw, paymentLabelFromBooking, toPublicUser } from '../utils/formatters.js';
import {
  appendBookingEvent,
  applyBookingStatusChange,
  claimLeadForQuote,
  rebuildBookingSearchText,
  settleQuotes,
} from './bookingLifecycle.service.js';

const ADVANCE_FRAC = 0.3;

const ensureBookingOwner = async (bookingId, userId) => {
  const booking = await Booking.findById(bookingId);
  if (!booking) throw new ApiError(404, 'Booking not found');
  if (String(booking.customerId) !== String(userId)) throw new ApiError(403, 'Access denied for this booking');
  return booking;
};

const gstBreakdown = (subtotal, settings) => {
  const gstEnabled = settings?.gstEnabled !== false;
  const pct = (settings?.gstPercentage ?? 18) / 100;
  const sub = Number(subtotal);
  if (!gstEnabled) return { subtotal: sub, gstAmount: 0, totalWithGst: sub };
  const gstAmount = Math.round(sub * pct * 100) / 100;
  return { subtotal: sub, gstAmount, totalWithGst: Math.round((sub + gstAmount) * 100) / 100 };
};

const bookingRef = (bookingId) => `LBR-${String(bookingId).replace(/-/g, '').slice(-8).toUpperCase()}`;

export const getDashboardStats = async (userId) => {
  const leadIds = await Lead.find({ customerId: userId }).distinct('_id');
  const [activeBookings, pendingQuotes, reviewsGiven] = await Promise.all([
    Booking.countDocuments({ customerId: userId, rawStatus: { $in: ['pending_payment', 'confirmed', 'on_trip'] } }),
    Quote.countDocuments({ leadId: { $in: leadIds }, status: 'pending' }),
    Review.countDocuments({ customerId: userId }),
  ]);
  return {
    activeBookings: String(activeBookings),
    pendingQuotes: String(pendingQuotes),
    reviewsGiven: String(reviewsGiven),
  };
};

export const getBookings = async (userId) => {
  const settings = await Setting.findOne().sort({ createdAt: -1 }).lean();
  const gstRatePercent = settings?.gstPercentage ?? 18;
  const [rows, pendingLeads] = await Promise.all([
    Booking.find({ customerId: userId }).sort({ createdAt: -1 }).populate('leadId').populate('vendorId', 'companyName').lean(),
    Lead.find({ customerId: userId, acceptedQuoteId: null, directBookingId: null }).sort({ createdAt: -1 }).lean(),
  ]);
  const bookingIds = rows.map((b) => b._id);
  const invoices = bookingIds.length
    ? await Invoice.find({ bookingId: { $in: bookingIds } }).lean()
    : [];
  const reviewedIds = new Set(
    (await Review.find({ customerId: userId, bookingId: { $ne: null } }).distinct('bookingId')).map(String),
  );
  const invoiceByBooking = new Map(invoices.map((inv) => [String(inv.bookingId), inv]));

  const bookingRows = rows.map((b) => {
    const lead = b.leadId || {};
    const vendor = b.vendorId || {};
    const bal = Math.max(0, Number(b.totalWithGst) - Number(b.amountPaid || 0));
    const invoice = invoiceByBooking.get(String(b._id));
    return {
      id: String(b._id),
      bookingRef: bookingRef(b._id),
      invoiceId: invoice ? String(invoice._id) : null,
      invoiceNumber: invoice?.number || null,
      from: lead.pickup || '',
      to: lead.drop || '',
      date: lead.journeyDate ? new Date(lead.journeyDate).toLocaleDateString('en-IN') : '—',
      bus: lead.busType || '—',
      vendor: vendor.companyName || 'Operator being assigned',
      driver: b.driver?.name ? { name: b.driver.name, phone: b.driver.phone || '' } : null,
      reviewed: reviewedIds.has(String(b._id)),
      status: b.displayStatus || displayStatusFromRaw(b.rawStatus),
      rawStatus: b.rawStatus,
      amount: formatInr(b.totalWithGst),
      subtotal: formatInr(b.subtotal),
      gstAmount: formatInr(b.gstAmount),
      totalWithGst: formatInr(b.totalWithGst),
      paymentType: b.paymentType,
      advanceRequired: formatInr(b.advanceRequired),
      amountPaid: formatInr(b.amountPaid),
      balanceDue: formatInr(bal),
      paymentStatus: paymentLabelFromBooking(b),
      gstRatePercent,
      createdAt: b.createdAt ? new Date(b.createdAt).toISOString() : '',
    };
  });
  const pendingRows = pendingLeads.map((lead) => ({
    id: String(lead._id),
    from: lead.pickup || '',
    to: lead.drop || '',
    date: lead.journeyDate ? new Date(lead.journeyDate).toLocaleDateString('en-IN') : '—',
    bus: lead.busType || '—',
    vendor: 'Awaiting vendor quotes',
    status: 'Awaiting Quotes',
    rawStatus: 'awaiting_quotes',
    amount: '—',
    subtotal: '—',
    gstAmount: '—',
    totalWithGst: '—',
    paymentType: '—',
    advanceRequired: '—',
    amountPaid: '—',
    balanceDue: '—',
    paymentStatus: 'Pending Quotes',
    gstRatePercent,
    createdAt: lead.createdAt ? new Date(lead.createdAt).toISOString() : '',
  }));
  const merged = [...bookingRows, ...pendingRows].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  return {
    bookings: merged.map(({ createdAt, ...row }) => row),
  };
};

export const cancelBooking = async (bookingId, userId) => {
  const booking = await ensureBookingOwner(bookingId, userId);
  if (!['pending_payment', 'confirmed'].includes(booking.rawStatus)) {
    throw new ApiError(400, 'This booking can no longer be cancelled online. Please contact support.');
  }
  await applyBookingStatusChange(booking, 'cancelled', { userId, note: 'Cancelled by customer' });
  return { ok: true };
};

export const getQuotes = async (userId) => {
  const settings = await Setting.findOne().sort({ createdAt: -1 }).lean();
  const leadIds = await Lead.find({ customerId: userId }).distinct('_id');
  const quotes = await Quote.find({ leadId: { $in: leadIds }, status: 'pending' })
    .populate('vendorId', 'companyName rating')
    .populate('leadId', 'pickup drop busType journeyDate')
    .sort({ createdAt: -1 })
    .lean();
  return {
    quotes: quotes.map((q) => {
      const lead = q.leadId || {};
      const vendor = q.vendorId || {};
      const totals = gstBreakdown(q.amount, settings);
      return {
        id: String(q._id),
        vendor: vendor.companyName || 'Vendor',
        route: `${lead.pickup || ''} → ${lead.drop || ''}`,
        bus: lead.busType || '—',
        price: formatInr(totals.totalWithGst),
        amount: totals.totalWithGst,
        quoteSubtotal: totals.subtotal,
        gstAmount: totals.gstAmount,
        totalWithGst: totals.totalWithGst,
        rating: vendor.rating || 0,
        responseTime: `${q.responseMinutes ?? 0} min`,
        responseMinutes: q.responseMinutes ?? 0,
        inclusions: q.inclusions ?? '',
        terms: q.terms ?? '',
        date: lead.journeyDate ? new Date(lead.journeyDate).toLocaleDateString('en-IN') : '',
      };
    }),
  };
};

export const acceptQuote = async (quoteId, userId, body = {}) => {
  if (!body.policyAccepted) throw new ApiError(400, 'You must accept the refund & cancellation policy.');
  const paymentType = body.paymentType === 'full' ? 'full' : 'advance';
  const quote = await Quote.findById(quoteId);
  if (!quote) throw new ApiError(404, 'Quote not found');
  const lead = await Lead.findById(quote.leadId);
  if (!lead || String(lead.customerId) !== String(userId)) throw new ApiError(403, 'Access denied for this quote');
  const settings = await Setting.findOne().sort({ createdAt: -1 }).lean();
  let baseAmount = Number(quote.amount);
  let discountAmount = 0;
  let couponCode = body.couponCode || lead.couponCode || '';
  if (couponCode) {
    const OfferService = await import('./offer.service.js');
    const coupon = await OfferService.validateCoupon(couponCode, {
      target: 'customer',
      amount: baseAmount,
      userId,
    });
    discountAmount = coupon.discountAmount;
    baseAmount = Math.max(0, baseAmount - discountAmount);
    couponCode = coupon.code;
  }
  const totals = gstBreakdown(baseAmount, settings);
  const commissionRate = (settings?.vendorCommissionPercentage ?? 10) / 100;
  const commissionDeducted = totals.subtotal * commissionRate;
  const advanceRequired = paymentType === 'full' ? totals.totalWithGst : Math.round(totals.totalWithGst * ADVANCE_FRAC * 100) / 100;
  const payoutAmount = totals.subtotal - commissionDeducted;
  const releaseLead = await claimLeadForQuote(lead, quote);
  const booking = await Booking.create({
    leadId: lead._id,
    quoteId: quote._id,
    customerId: userId,
    vendorId: quote.vendorId,
    companyId: lead.companyId || null,
    couponCode,
    discountAmount,
    subtotal: totals.subtotal,
    gstAmount: totals.gstAmount,
    totalWithGst: totals.totalWithGst,
    paymentType,
    advanceRequired,
    amountPaid: 0,
    rawStatus: 'pending_payment',
    displayStatus: displayStatusFromRaw('pending_payment'),
    commissionDeducted,
    payoutAmount,
  }).catch(async (err) => {
    await releaseLead();
    throw err;
  });
  await settleQuotes(lead, quote);
  await appendBookingEvent({
    bookingId: booking._id,
    type: 'status',
    message: 'Booking created from accepted quote',
    meta: { couponCode, discountAmount },
    createdBy: userId,
  });
  await rebuildBookingSearchText(booking._id);
  if (couponCode) {
    const OfferService = await import('./offer.service.js');
    await OfferService.redeemCoupon({
      code: couponCode,
      userId,
      bookingId: booking._id,
      discountAmount,
    });
  }
  const { notifyChannels } = await import('./notify.service.js');
  const user = await User.findById(userId).lean();
  if (user) {
    await notifyChannels({
      userId,
      email: user.email,
      phone: user.phone,
      subject: 'Booking created — complete payment to confirm',
      body: `Your booking ${bookingRef(booking._id)} is ready. Amount due: ₹${totals.totalWithGst}.`,
      channels: ['email', 'inapp'],
      type: 'booking',
      href: '/customer/bookings',
    });
  }
  return { ok: true, bookingId: String(booking._id), bookingRef: bookingRef(booking._id) };
};

export const declineQuote = async (quoteId, userId) => {
  const quote = await Quote.findById(quoteId);
  if (!quote) throw new ApiError(404, 'Quote not found');
  const lead = await Lead.findById(quote.leadId);
  if (!lead || String(lead.customerId) !== String(userId)) throw new ApiError(403, 'Access denied for this quote');
  if (quote.status !== 'pending') throw new ApiError(409, 'This quote is no longer available');
  quote.status = 'declined';
  await quote.save();
  return { ok: true };
};

export const getReviews = async (userId) => {
  const reviews = await Review.find({ customerId: userId }).sort({ createdAt: -1 }).lean();
  return {
    reviews: reviews.map((r) => ({
      id: String(r._id),
      rating: r.rating,
      comment: r.comment,
      createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : undefined,
    })),
  };
};

const refreshVendorRating = async (vendorId) => {
  const [stats] = await Review.aggregate([
    { $match: { vendorId } },
    { $group: { _id: null, average: { $avg: '$rating' } } },
  ]);
  await Vendor.updateOne({ _id: vendorId }, { rating: Math.round((stats?.average || 0) * 10) / 10 });
};

/** Reviews belong to a finished trip; the vendor is taken from the booking, never from the request. */
export const createReview = async ({ bookingId, rating, comment = '' }, userId) => {
  const booking = await ensureBookingOwner(bookingId, userId);
  if (booking.rawStatus !== 'completed') throw new ApiError(400, 'You can review a trip after it is completed');
  if (await Review.findOne({ bookingId, customerId: userId })) throw new ApiError(409, 'You already reviewed this trip');
  const review = await Review.create({ bookingId, customerId: userId, vendorId: booking.vendorId, rating, comment });
  await refreshVendorRating(booking.vendorId);
  return { ok: true, id: String(review._id) };
};

export const updateProfile = async (userId, { name, phone }) => {
  const changes = {};
  if (name !== undefined) changes.name = name;
  if (phone !== undefined) changes.phone = phone;
  const user = await User.findByIdAndUpdate(userId, { $set: changes }, { new: true });
  if (!user) throw new ApiError(404, 'User not found');
  return { user: toPublicUser(user) };
};
