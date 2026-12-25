import crypto from 'crypto';
import { Booking } from '../models/Booking.js';
import { Payment } from '../models/Payment.js';
import { razorpay } from '../integrations/razorpay.js';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { logger } from '../utils/logger.js';
import { displayStatusFromRaw } from '../utils/formatters.js';
import { canAccessBooking } from './access.service.js';
import {
  appendBookingEvent,
  ensureInvoiceForBooking,
  notifyBookingConfirmed,
  rebuildBookingSearchText,
  releasePayoutIfEarned,
} from './bookingLifecycle.service.js';

const REFUND_LOCK_MS = 5 * 60 * 1000;
const MIN_WEBHOOK_SECRET_LENGTH = 8;

const toPaise = (rupees) => Math.round(Number(rupees || 0) * 100);

const signaturesMatch = (expected, received) => {
  const a = Buffer.from(String(expected));
  const b = Buffer.from(String(received || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

const hmac = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('hex');

const razorpayError = (err, fallback) =>
  new ApiError(502, err?.error?.description || err?.message || fallback);

const amountDuePaise = (booking, purpose) => {
  const paid = Number(booking.amountPaid || 0);
  const remaining = Number(booking.totalWithGst) - paid;
  if (remaining <= 0) throw new ApiError(400, 'No payment pending');
  if (purpose === 'full' || purpose === 'balance') return toPaise(remaining);
  if (purpose === 'advance') return toPaise(Math.max(Number(booking.advanceRequired) - paid, 0));
  throw new ApiError(400, 'Invalid payment purpose');
};

export const createRazorpayOrder = async ({ bookingId, purpose, user }) => {
  const booking = await Booking.findById(bookingId);
  if (!booking) throw new ApiError(404, 'Booking not found');
  if (!(await canAccessBooking(user, booking))) throw new ApiError(403, 'Access denied for this booking');
  if (booking.rawStatus === 'cancelled') throw new ApiError(400, 'Cancelled booking cannot be paid');
  const amount = amountDuePaise(booking, purpose);
  if (amount <= 0) throw new ApiError(400, 'No payable amount for this purpose');

  let order;
  try {
    order = await razorpay.orders.create({
      amount,
      currency: 'INR',
      receipt: String(booking._id),
      notes: { bookingId: String(booking._id), purpose },
    });
  } catch (err) {
    throw razorpayError(err, 'Could not start the payment');
  }
  await Payment.create({
    bookingId: booking._id,
    razorpayOrderId: order.id,
    amountPaise: amount,
    currency: 'INR',
    purpose,
    status: 'created',
    raw: order,
  });
  return { id: order.id, amount: order.amount, currency: order.currency, keyId: env.RAZORPAY_KEY_ID };
};

/**
 * Marks an order paid and credits its booking exactly once, even when the browser
 * callback and the Razorpay webhook arrive together.
 */
const creditPayment = async ({ orderId, paymentId, raw, userId = null }) => {
  const payment = await Payment.findOneAndUpdate(
    { razorpayOrderId: orderId, status: { $in: ['created', 'failed'] } },
    { $set: { status: 'paid', razorpayPaymentId: paymentId, raw } },
    { new: true },
  );
  if (!payment) return null;

  const amount = payment.amountPaise / 100;
  const booking = await Booking.findByIdAndUpdate(payment.bookingId, { $inc: { amountPaid: amount } }, { new: true });
  if (!booking) {
    logger.error('payment_without_booking', { paymentId: String(payment._id) });
    return payment;
  }
  await appendBookingEvent({
    bookingId: booking._id,
    type: 'payment',
    message: `Payment of ₹${amount.toFixed(0)} received (${payment.purpose})`,
    meta: { amount, purpose: payment.purpose, paymentId: String(payment._id) },
    createdBy: userId,
  });

  if (booking.rawStatus === 'pending_payment' && booking.amountPaid >= booking.advanceRequired - 0.01) {
    const confirmed = await Booking.updateOne(
      { _id: booking._id, rawStatus: 'pending_payment' },
      { $set: { rawStatus: 'confirmed', displayStatus: displayStatusFromRaw('confirmed') } },
    );
    if (confirmed.modifiedCount) {
      await appendBookingEvent({
        bookingId: booking._id,
        type: 'status',
        message: 'Status changed from pending_payment to confirmed',
        meta: { from: 'pending_payment', to: 'confirmed' },
        createdBy: userId,
      });
      await ensureInvoiceForBooking(booking._id);
      // Messages must never undo a payment that already went through.
      await notifyBookingConfirmed(booking).catch((err) => logger.error('booking_confirm_notice_failed', { message: err.message }));
    }
  }
  await releasePayoutIfEarned(booking._id);
  await rebuildBookingSearchText(booking._id);
  return payment;
};

export const verifyRazorpayPayment = async (
  { razorpay_order_id, razorpay_payment_id, razorpay_signature },
  user,
) => {
  const expected = hmac(env.RAZORPAY_KEY_SECRET, `${razorpay_order_id}|${razorpay_payment_id}`);
  if (!signaturesMatch(expected, razorpay_signature)) throw new ApiError(400, 'Invalid Razorpay signature');
  const payment = await Payment.findOne({ razorpayOrderId: razorpay_order_id }).lean();
  if (!payment) throw new ApiError(404, 'Payment order not found');
  const booking = await Booking.findById(payment.bookingId).lean();
  if (!booking) throw new ApiError(404, 'Booking not found');
  if (!(await canAccessBooking(user, booking))) throw new ApiError(403, 'Access denied for this payment');

  const credited = await creditPayment({
    orderId: razorpay_order_id,
    paymentId: razorpay_payment_id,
    raw: { ...(payment.raw || {}), verifiedAt: new Date().toISOString(), razorpay_payment_id },
    userId: user.sub,
  });
  return { ok: true, bookingId: String(booking._id), ...(credited ? {} : { alreadyProcessed: true }) };
};

/* ---------------- Refunds ---------------- */

const syncBookingRefundTotal = async (bookingId) => {
  const payments = await Payment.find({ bookingId }).select('refundedPaise').lean();
  const amountRefunded = payments.reduce((sum, p) => sum + Number(p.refundedPaise || 0), 0) / 100;
  return Booking.findByIdAndUpdate(bookingId, { $set: { amountRefunded } }, { new: true });
};

const recordRefundedTotal = (payment, refundedPaise, extra = {}) =>
  Payment.updateOne(
    { _id: payment._id },
    {
      $set: { status: refundedPaise >= payment.amountPaise ? 'refunded' : 'paid', ...extra },
      $max: { refundedPaise },
    },
  );

/**
 * Sends money back through Razorpay. Without `amount` everything still refundable is returned.
 * Razorpay is asked what was already refunded first, so a repeated click cannot refund twice.
 */
export const refundBooking = async (bookingId, { amount = null, adminUserId = null } = {}) => {
  const booking = await Booking.findOneAndUpdate(
    { _id: bookingId, $or: [{ refundLockedAt: null }, { refundLockedAt: { $lt: new Date(Date.now() - REFUND_LOCK_MS) } }] },
    { $set: { refundLockedAt: new Date() } },
    { new: true },
  );
  if (!booking) {
    if (await Booking.exists({ _id: bookingId })) throw new ApiError(409, 'A refund for this booking is already running');
    throw new ApiError(404, 'Booking not found');
  }

  try {
    const payments = await Payment.find({ bookingId, status: 'paid', razorpayPaymentId: { $ne: '' } }).sort({ createdAt: -1 });
    const refundable = [];
    for (const payment of payments) {
      const remote = await razorpay.payments.fetch(payment.razorpayPaymentId).catch((err) => {
        throw razorpayError(err, 'Could not read the payment from Razorpay');
      });
      const alreadyRefunded = Number(remote.amount_refunded || 0);
      if (alreadyRefunded > Number(payment.refundedPaise || 0)) await recordRefundedTotal(payment, alreadyRefunded);
      const left = payment.amountPaise - alreadyRefunded;
      if (left > 0) refundable.push({ payment, alreadyRefunded, left });
    }
    const available = refundable.reduce((sum, r) => sum + r.left, 0);
    if (available <= 0) {
      await syncBookingRefundTotal(bookingId);
      throw new ApiError(400, 'There is no online payment left to refund on this booking');
    }
    const requested = amount == null ? available : toPaise(amount);
    if (requested <= 0) throw new ApiError(400, 'Refund amount must be more than zero');
    if (requested > available) {
      throw new ApiError(400, `Only ₹${(available / 100).toFixed(2)} can be refunded on this booking`);
    }

    let left = requested;
    for (const item of refundable) {
      if (left <= 0) break;
      const part = Math.min(left, item.left);
      let refund;
      try {
        refund = await razorpay.payments.refund(item.payment.razorpayPaymentId, {
          amount: part,
          notes: { bookingId: String(bookingId) },
        });
      } catch (err) {
        await syncBookingRefundTotal(bookingId);
        const sent = (requested - left) / 100;
        const problem = razorpayError(err, 'Razorpay rejected the refund');
        if (sent > 0) problem.message = `₹${sent.toFixed(2)} was refunded, then Razorpay failed: ${problem.message}`;
        throw problem;
      }
      await recordRefundedTotal(item.payment, item.alreadyRefunded + part);
      left -= part;
      await appendBookingEvent({
        bookingId,
        type: 'payment',
        message: `Refund of ₹${(part / 100).toFixed(2)} sent through Razorpay`,
        meta: { amount: part / 100, refundId: refund?.id || '' },
        createdBy: adminUserId,
      });
    }

    const updated = await syncBookingRefundTotal(bookingId);
    const everythingReturned = requested === available;
    // A part refund on a finished trip is goodwill: the vendor still did the work.
    if (updated.rawStatus !== 'completed' || everythingReturned) {
      const set = { rawStatus: 'cancelled', displayStatus: displayStatusFromRaw('cancelled') };
      if (updated.payoutStatus !== 'paid') set.payoutStatus = 'refunded';
      await Booking.updateOne({ _id: bookingId }, { $set: set });
    }
    return { ok: true, refunded: requested / 100 };
  } finally {
    await Booking.updateOne({ _id: bookingId }, { $set: { refundLockedAt: null } });
  }
};

/* ---------------- Webhook ---------------- */

export const handleWebhook = async (rawBody, signature) => {
  if (env.RAZORPAY_WEBHOOK_SECRET.length < MIN_WEBHOOK_SECRET_LENGTH) {
    logger.error('razorpay_webhook_secret_missing_or_too_short');
    throw new ApiError(503, 'Webhook is not configured');
  }
  if (!rawBody || !signaturesMatch(hmac(env.RAZORPAY_WEBHOOK_SECRET, rawBody), signature)) {
    throw new ApiError(400, 'Invalid webhook signature');
  }
  const body = JSON.parse(rawBody.toString('utf8'));
  const entity = body.payload?.payment?.entity;
  if (!entity?.order_id) return { ok: true };

  if (body.event === 'payment.captured') {
    await creditPayment({ orderId: entity.order_id, paymentId: entity.id, raw: body });
  }
  if (body.event === 'refund.processed') {
    const payment = await Payment.findOne({ razorpayOrderId: entity.order_id });
    if (payment) {
      const refunded = Number(entity.amount_refunded || body.payload?.refund?.entity?.amount || 0);
      await recordRefundedTotal(payment, Math.max(refunded, Number(payment.refundedPaise || 0)));
      await syncBookingRefundTotal(payment.bookingId);
    }
  }
  return { ok: true };
};
