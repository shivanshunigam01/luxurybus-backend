import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { Booking } from '../models/Booking.js';
import { Lead } from '../models/Lead.js';
import { Setting } from '../models/Setting.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { displayStatusFromRaw } from '../utils/formatters.js';
import { appendBookingEvent, rebuildBookingSearchText } from './bookingLifecycle.service.js';
import { ensureCatalogSeeded, listCategories, listVehicles, vehiclesForCategory } from './catalog.service.js';
import { completeAddress, locateAddress, roadKm } from './geo.service.js';
import { seatsLabel } from './catalogContent.js';

const LOCAL_KM = 40;
const LOCAL_PACKAGE_KM = 80;
/** A one-way bus still drives home empty; taxis usually find a return ride. */
const ONE_WAY_FACTOR = { cab: 1.3, other: 1.8 };
const TOKEN_USE = 'booking-pay';
const round2 = (n) => Math.round(n * 100) / 100;

const settingsNow = async () => (await Setting.findOne().sort({ createdAt: -1 }).lean()) || {};

const todayInIndia = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

const tripDays = ({ tripType, journeyDate, returnDate }) => {
  if (journeyDate < todayInIndia()) throw new ApiError(400, 'Please choose a travel date from today onwards');
  if (tripType !== 'round' || !returnDate) return 1;
  if (returnDate < journeyDate) throw new ApiError(400, 'Return date cannot be before the travel date');
  const days = Math.round((Date.parse(returnDate) - Date.parse(journeyDate)) / 86_400_000) + 1;
  if (days > 60) throw new ApiError(400, 'For trips longer than 60 days please send us a request and we will share a contract price');
  return days;
};

const fareFor = (vehicle, { distanceKm, tripType, days }, settings) => {
  const isCab = vehicle.category === 'cab';
  const minKm = vehicle.minKmPerDay || 250;
  let chargedKm;
  let base;
  let driver = 0;
  let kind = 'outstation';
  if (distanceKm <= LOCAL_KM && vehicle.localDayFare > 0) {
    kind = 'local';
    chargedKm = LOCAL_PACKAGE_KM * days;
    base = vehicle.localDayFare * days;
  } else {
    const run = tripType === 'round' ? distanceKm * 2 : distanceKm * (isCab ? ONE_WAY_FACTOR.cab : ONE_WAY_FACTOR.other);
    // One-way trips over 600 km take the driver more than a day.
    const drivingDays = Math.max(days, Math.ceil(distanceKm / 600));
    chargedKm = Math.round(Math.max(run, minKm * drivingDays));
    base = chargedKm * vehicle.perKm;
    driver = (vehicle.driverPerDay || 0) * drivingDays;
  }
  const subtotal = Math.round(base + driver);
  const gstRate = settings.gstEnabled === false ? 0 : (settings.gstPercentage ?? 18);
  const gstAmount = round2((subtotal * gstRate) / 100);
  const total = round2(subtotal + gstAmount);
  const advance = round2((total * (settings.advancePercent ?? 30)) / 100);
  return { kind, chargedKm, base: Math.round(base), driver, subtotal, gstRate, gstAmount, total, advance };
};

const planTrip = async (trip) => {
  const days = tripDays(trip);
  const [from, to] = await Promise.all([locateAddress(trip.pickup), locateAddress(trip.drop)]);
  if (!from || !to) return { days, route: null };
  const distanceKm = from.slug && from.slug === to.slug ? 10 : roadKm(from, to);
  return { days, route: { from: from.name, to: to.name, fromSlug: from.slug, toSlug: to.slug, distanceKm } };
};

/** Fares for every vehicle that suits the trip. Without a known distance the customer sends a request instead. */
export const quoteTrip = async (trip) => {
  await ensureCatalogSeeded();
  const [settings, all, plan] = await Promise.all([settingsNow(), listVehicles(), planTrip(trip)]);
  let list = all;
  if (trip.categorySlug) {
    const category = (await listCategories()).find((c) => c.slug === trip.categorySlug);
    if (category) list = vehiclesForCategory(category, all);
  }
  const onlinePay = settings.instantBookingEnabled !== false && Boolean(plan.route);
  const vehicles = list.map((v) => ({
    slug: v.slug,
    name: v.name,
    category: v.category,
    rentalCategorySlugs: v.rentalCategorySlugs,
    seats: seatsLabel(v),
    seatsMax: v.seatsMax,
    imageUrl: v.imageUrl,
    fare: onlinePay && v.perKm > 0 ? fareFor(v, { distanceKm: plan.route.distanceKm, tripType: trip.tripType, days: plan.days }, settings) : null,
  }));
  return { route: plan.route, days: plan.days, onlinePay, advancePercent: settings.advancePercent ?? 30, vehicles };
};

const buyerFor = async ({ name, phone, email }, authUser) => {
  if (authUser && ['customer', 'b2b'].includes(authUser.role)) {
    return { userId: authUser.sub, companyId: authUser.role === 'b2b' ? authUser.companyId : null };
  }
  const address = String(email).toLowerCase().trim();
  const existing = await User.findOne({ email: address }).select('role blocked').lean();
  if (existing) {
    if (existing.blocked) throw new ApiError(403, 'This account is blocked. Please contact support.');
    if (existing.role !== 'customer') throw new ApiError(409, 'This email belongs to a business account. Please log in, or use another email.');
    return { userId: existing._id, companyId: null };
  }
  // No password is set: the customer can open the account later through "Forgot password" or Google.
  const user = await User.create({ email: address, name, phone, role: 'customer', passwordHash: null });
  return { userId: user._id, companyId: null };
};

export const bookInstant = async (body, authUser) => {
  if (!body.policyAccepted) throw new ApiError(400, 'Please accept the refund and cancellation policy.');
  await ensureCatalogSeeded();
  const [settings, vehicles, plan] = await Promise.all([settingsNow(), listVehicles(), planTrip(body)]);
  if (settings.instantBookingEnabled === false) throw new ApiError(409, 'Online booking is paused. Please send us a request and we will call you.');
  const vehicle = vehicles.find((v) => v.slug === body.vehicleSlug);
  if (!vehicle || !(vehicle.perKm > 0)) throw new ApiError(400, 'This vehicle is available on request only');
  if (!plan.route) throw new ApiError(400, 'We could not find this route. Please add the city name to both addresses.');
  if (vehicle.seatsMax && body.passengers > vehicle.seatsMax) {
    throw new ApiError(400, `${vehicle.name} has ${vehicle.seatsMax} seats. Please choose a bigger vehicle.`);
  }
  const fare = fareFor(vehicle, { distanceKm: plan.route.distanceKm, tripType: body.tripType, days: plan.days }, settings);
  if (body.expectedTotal && Math.abs(body.expectedTotal - fare.total) > 1) {
    throw new ApiError(409, 'The fare has changed. Please check the new fare and book again.');
  }
  const { userId, companyId } = await buyerFor(body, authUser);
  const commission = round2(fare.subtotal * ((settings.vendorCommissionPercentage ?? 10) / 100));
  const lead = await Lead.create({
    customerId: userId,
    companyId,
    guestName: body.name,
    guestPhone: body.phone,
    guestEmail: String(body.email || '').toLowerCase().trim(),
    pickup: await completeAddress(body.pickup),
    drop: await completeAddress(body.drop),
    journeyDate: body.journeyDate,
    journeyTime: body.journeyTime,
    returnDate: body.tripType === 'round' ? body.returnDate || '' : '',
    passengers: body.passengers,
    busType: vehicle.name,
    purpose: body.purpose || '',
    notes: body.notes || '',
    source: 'instant',
  });
  let booking;
  try {
    booking = await Booking.create({
      leadId: lead._id,
      customerId: userId,
      companyId,
      source: 'instant',
      vehicleSlug: vehicle.slug,
      fareDetails: { ...fare, ...plan.route, days: plan.days, tripType: body.tripType },
      subtotal: fare.subtotal,
      gstAmount: fare.gstAmount,
      totalWithGst: fare.total,
      paymentType: body.paymentType,
      advanceRequired: body.paymentType === 'full' ? fare.total : fare.advance,
      rawStatus: 'pending_payment',
      displayStatus: displayStatusFromRaw('pending_payment'),
      commissionDeducted: commission,
      payoutAmount: round2(fare.subtotal - commission),
    });
    await Lead.updateOne({ _id: lead._id }, { $set: { directBookingId: booking._id } });
  } catch (err) {
    await Lead.deleteOne({ _id: lead._id });
    throw err;
  }
  await appendBookingEvent({ bookingId: booking._id, type: 'status', message: `Booked online: ${vehicle.name}, ${plan.route.distanceKm} km`, meta: fare, createdBy: userId });
  await rebuildBookingSearchText(booking._id);
  return {
    ok: true,
    bookingId: String(booking._id),
    bookingRef: `LBR-${String(booking._id).slice(-8).toUpperCase()}`,
    amountDue: booking.advanceRequired,
    total: booking.totalWithGst,
    payToken: jwt.sign({ use: TOKEN_USE, bookingId: String(booking._id) }, env.JWT_SECRET, { expiresIn: '2h' }),
  };
};

/** The pay token opens exactly one booking for payment and nothing else. */
export const buyerFromPayToken = async (token, bookingId = null) => {
  let claims;
  try {
    claims = jwt.verify(String(token || ''), env.JWT_SECRET);
  } catch {
    throw new ApiError(401, 'This payment link has expired. Please log in to pay from My Bookings.');
  }
  if (claims.use !== TOKEN_USE || (bookingId && claims.bookingId !== bookingId)) throw new ApiError(403, 'Access denied for this booking');
  const booking = await Booking.findById(claims.bookingId).select('customerId').lean();
  if (!booking) throw new ApiError(404, 'Booking not found');
  return { bookingId: claims.bookingId, user: { sub: String(booking.customerId), role: 'customer' } };
};
