import { Booking } from '../models/Booking.js';
import { BookingEvent } from '../models/BookingEvent.js';
import { Invoice } from '../models/Invoice.js';
import { Lead } from '../models/Lead.js';
import { User } from '../models/User.js';
import { Vendor } from '../models/Vendor.js';
import { Bus } from '../models/Bus.js';
import { B2BCompany } from '../models/B2BCompany.js';
import { Setting } from '../models/Setting.js';
import { env } from '../config/env.js';
import { sendEmail } from '../integrations/mailer.js';
import { Quote } from '../models/Quote.js';
import { ApiError } from '../utils/ApiError.js';
import { displayStatusFromRaw, formatInr } from '../utils/formatters.js';

export const appendBookingEvent = async ({ bookingId, type, message, meta = {}, createdBy = null }) => {
  return BookingEvent.create({ bookingId, type, message, meta, createdBy });
};

export const rebuildBookingSearchText = async (bookingId) => {
  const booking = await Booking.findById(bookingId).lean();
  if (!booking) return;
  const [lead, customer, vendor, company, bus] = await Promise.all([
    booking.leadId ? Lead.findById(booking.leadId).lean() : null,
    booking.customerId ? User.findById(booking.customerId).lean() : null,
    booking.vendorId ? Vendor.findById(booking.vendorId).lean() : null,
    booking.companyId ? B2BCompany.findById(booking.companyId).lean() : null,
    booking.assignedBusId ? Bus.findById(booking.assignedBusId).lean() : null,
  ]);
  const parts = [
    String(booking._id),
    lead?.guestName,
    lead?.guestPhone,
    lead?.guestEmail,
    lead?.pickup,
    lead?.drop,
    lead?.vehicleType,
    customer?.name,
    customer?.email,
    customer?.phone,
    vendor?.companyName,
    company?.companyName,
    company?.email,
    company?.phone,
    bus?.name,
    bus?.registrationNumber,
    booking.driver?.name,
    booking.driver?.phone,
    booking.couponCode,
  ].filter(Boolean);
  await Booking.updateOne({ _id: bookingId }, { searchText: parts.join(' ').toLowerCase() });
};

export const nextInvoiceNumber = async () => {
  const year = new Date().getFullYear();
  const settings = await Setting.findOneAndUpdate(
    {},
    { $inc: { invoiceCounter: 1 }, $setOnInsert: { invoicePrefix: 'LBR-INV' } },
    { upsert: true, new: true, sort: { createdAt: -1 } },
  );
  const prefix = settings.invoicePrefix || 'LBR-INV';
  const seq = String(settings.invoiceCounter).padStart(6, '0');
  return `${prefix}-${year}-${seq}`;
};

export const ensureInvoiceForBooking = async (bookingId) => {
  const existing = await Invoice.findOne({ bookingId });
  if (existing) return existing;
  const booking = await Booking.findById(bookingId);
  if (!booking) return null;
  if (!['confirmed', 'on_trip', 'completed'].includes(booking.rawStatus)) return null;

  const [settings, company] = await Promise.all([
    Setting.findOne().sort({ createdAt: -1 }).lean(),
    booking.companyId ? B2BCompany.findById(booking.companyId).lean() : null,
  ]);
  const number = await nextInvoiceNumber();
  return Invoice.create({
    number,
    bookingId: booking._id,
    companyId: booking.companyId || null,
    customerId: booking.customerId,
    vendorId: booking.vendorId,
    lineItems: [{ description: `Booking ${String(booking._id).slice(-8)}`, amount: booking.subtotal }],
    taxable: booking.subtotal,
    gstAmount: booking.gstAmount,
    total: booking.totalWithGst,
    gstinBuyer: company?.gstin || '',
    gstinSeller: settings?.gstNumber || '',
    status: 'issued',
    pdfMeta: { bookingRef: String(booking._id) },
  });
};

/** Tells the customer the trip is confirmed, and the team when a direct booking still needs an operator. */
export const notifyBookingConfirmed = async (booking) => {
  const [lead, user] = await Promise.all([Lead.findById(booking.leadId).lean(), User.findById(booking.customerId).lean()]);
  const ref = `LBR-${String(booking._id).slice(-8).toUpperCase()}`;
  const balance = Math.max(0, booking.totalWithGst - booking.amountPaid);
  const trip = `${lead?.pickup} to ${lead?.drop}\nDate: ${lead?.journeyDate} ${lead?.journeyTime}\nVehicle: ${lead?.busType}\nPassengers: ${lead?.passengers}`;
  const { notifyChannels } = await import('./notify.service.js');
  if (user) {
    await notifyChannels({
      userId: user._id,
      email: user.email,
      subject: `Booking ${ref} is confirmed`,
      body: `Thank you! ${booking.amountPaid > 0 ? `We received ${formatInr(booking.amountPaid)} and your` : 'Your'} trip is confirmed.\n\n${trip}\nBalance to pay: ${formatInr(balance)}\n\nDriver and vehicle details will be shared before the journey. See everything in My Bookings; if you booked without an account, use "Forgot password" with this email to open it.`,
      type: 'booking',
      href: '/customer/bookings',
    });
  }
  const { notifyAdmins } = await import('./notify.service.js');
  await notifyAdmins({ title: booking.amountPaid > 0 ? `Booking ${ref} is paid and confirmed` : `Booking ${ref} is confirmed`, body: `${lead?.pickup} → ${lead?.drop}: ${formatInr(booking.amountPaid)} received`, type: 'booking', href: '/admin/bookings' });
  const vendor = booking.vendorId ? await Vendor.findById(booking.vendorId).populate('userId', 'email').lean() : null;
  if (vendor?.userId) {
    await notifyChannels({
      userId: vendor.userId._id,
      email: vendor.userId.email,
      subject: `Trip ${ref} is confirmed`,
      body: `This trip is confirmed for ${vendor.companyName}.\n\n${trip}\n\nOpen Bookings in your vendor panel to see it.`,
      type: 'booking',
      href: '/vendor/bookings',
      recipientType: 'vendor',
    });
  }
  if (booking.source === 'instant' && !booking.vendorId && booking.amountPaid > 0) {
    await sendEmail({
      to: env.BOOKING_ALERT_EMAIL || 'kartartravelsltd@gmail.com',
      subject: `Paid booking ${ref}: assign an operator`,
      text: `${formatInr(booking.amountPaid)} paid online.\n\n${trip}\nCustomer: ${lead?.guestName} ${lead?.guestPhone}\n\nOpen Admin > Bookings and assign an operator.`,
    });
  }
};

/** The vendor's payout unlocks only when the trip is done and the customer has paid in full. */
export const releasePayoutIfEarned = (bookingId) =>
  Booking.updateOne(
    {
      _id: bookingId,
      rawStatus: 'completed',
      payoutStatus: 'pending',
      payoutOverride: { $ne: true },
      $expr: { $gte: ['$amountPaid', { $subtract: ['$totalWithGst', 0.01] }] },
    },
    { $set: { payoutStatus: 'ready' } },
  );

/**
 * Reserve a trip request for one quote. Only one caller can win, so two clicks or two
 * colleagues cannot create two bookings. Returns a function that undoes the reservation.
 */
export const claimLeadForQuote = async (lead, quote, extra = {}) => {
  if (quote.status !== 'pending') throw new ApiError(409, 'This quote is no longer available');
  const claimed = await Lead.updateOne(
    { _id: lead._id, acceptedQuoteId: null, directBookingId: null },
    { $set: { acceptedQuoteId: quote._id, ...extra } },
  );
  if (!claimed.modifiedCount) throw new ApiError(409, 'A quote was already accepted for this trip');
  return () => Lead.updateOne({ _id: lead._id, acceptedQuoteId: quote._id }, { $set: { acceptedQuoteId: null } });
};

export const settleQuotes = async (lead, quote) => {
  await Quote.updateOne({ _id: quote._id }, { status: 'accepted' });
  await Quote.updateMany({ leadId: lead._id, _id: { $ne: quote._id } }, { status: 'declined' });
  const { notifyAdmins, notifyVendors } = await import('./notify.service.js');
  const body = `${lead.pickup} → ${lead.drop}, ${lead.journeyDate}. Waiting for the customer's payment.`;
  await Promise.all([
    notifyVendors([quote.vendorId], { title: 'Your quotation was accepted', body, type: 'booking', href: '/vendor/bookings' }),
    notifyAdmins({ title: 'A quotation was accepted', body, type: 'booking', href: '/admin/bookings' }),
  ]).catch(() => {});
};

export const applyBookingStatusChange = async (booking, status, { userId = null, note = '' } = {}) => {
  const prev = booking.rawStatus;
  booking.rawStatus = status;
  booking.displayStatus = displayStatusFromRaw(status);
  await booking.save();
  if (status === 'completed') await releasePayoutIfEarned(booking._id);
  await appendBookingEvent({
    bookingId: booking._id,
    type: 'status',
    message: note || `Status changed from ${prev} to ${status}`,
    meta: { from: prev, to: status },
    createdBy: userId,
  });
  if (['confirmed', 'on_trip', 'completed'].includes(status)) {
    await ensureInvoiceForBooking(booking._id);
  }
  await rebuildBookingSearchText(booking._id);
  if (status === 'cancelled' && prev !== 'cancelled' && Number(booking.amountPaid) > Number(booking.amountRefunded || 0)) {
    await sendEmail({
      to: env.BOOKING_ALERT_EMAIL || 'kartartravelsltd@gmail.com',
      subject: 'Refund review needed for a cancelled booking',
      text: `Booking ${String(booking._id)} was cancelled after ${formatInr(booking.amountPaid)} was paid. Review the refund in Admin → Payments.`,
    });
  }
  return booking;
};
