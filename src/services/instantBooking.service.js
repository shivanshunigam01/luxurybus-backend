import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { Booking } from '../models/Booking.js';
import { ApiError } from '../utils/ApiError.js';
import { ensureCatalogSeeded, listCategories, listVehicles, vehiclesForCategory } from './catalog.service.js';
import { locateAddress, roadKm } from './geo.service.js';
import { seatsLabel } from './catalogContent.js';

const TOKEN_USE = 'booking-pay';

const todayInIndia = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

const tripDays = ({ tripType, journeyDate, returnDate }) => {
  if (journeyDate < todayInIndia()) throw new ApiError(400, 'Please choose a travel date from today onwards');
  if (tripType !== 'round' || !returnDate) return 1;
  if (returnDate < journeyDate) throw new ApiError(400, 'Return date cannot be before the travel date');
  const days = Math.round((Date.parse(returnDate) - Date.parse(journeyDate)) / 86_400_000) + 1;
  if (days > 60) throw new ApiError(400, 'For trips longer than 60 days please send us a request and we will share a contract price');
  return days;
};

const planTrip = async (trip) => {
  const days = tripDays(trip);
  const [from, to] = await Promise.all([locateAddress(trip.pickup), locateAddress(trip.drop)]);
  if (!from || !to) return { days, route: null };
  const distanceKm = from.slug && from.slug === to.slug ? 10 : roadKm(from, to);
  return { days, route: { from: from.name, to: to.name, fromSlug: from.slug, toSlug: to.slug, distanceKm } };
};

/** Public trip quotes list vehicles and route only — fares are never shown online. */
export const quoteTrip = async (trip) => {
  await ensureCatalogSeeded();
  const [all, plan] = await Promise.all([listVehicles(), planTrip(trip)]);
  let list = all;
  if (trip.categorySlug) {
    const category = (await listCategories()).find((c) => c.slug === trip.categorySlug);
    if (category) list = vehiclesForCategory(category, all);
  }
  const vehicles = list.map((v) => ({
    slug: v.slug,
    name: v.name,
    category: v.category,
    rentalCategorySlugs: v.rentalCategorySlugs,
    seats: seatsLabel(v),
    seatsMax: v.seatsMax,
    imageUrl: v.imageUrl,
    fare: null,
  }));
  return { route: plan.route, days: plan.days, onlinePay: false, advancePercent: 0, vehicles };
};

/** Instant fare checkout is off — customers send a request instead. */
export const bookInstant = async () => {
  throw new ApiError(409, 'Online fare checkout is paused. Please send us a request and we will call you.');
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
