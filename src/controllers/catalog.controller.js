import { asyncHandler } from '../utils/asyncHandler.js';
import * as Catalog from '../services/catalog.service.js';
import * as Instant from '../services/instantBooking.service.js';
import * as PaymentService from '../services/payment.service.js';
import { searchPlaces } from '../services/geo.service.js';
import { Payment } from '../models/Payment.js';
import { ApiError } from '../utils/ApiError.js';

const xml = (res, body) => res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(body);

export const catalog = asyncHandler(async (_req, res) => res.json(await Catalog.publicCatalog()));
export const cities = asyncHandler(async (_req, res) => res.json({ cities: await Catalog.publicCities() }));
export const page = asyncHandler(async (req, res) => res.json(await Catalog.resolvePage(req.query.path)));
export const places = asyncHandler(async (req, res) => {
  await Catalog.ensureCatalogSeeded();
  res.json({ places: await searchPlaces(req.query.q) });
});
export const sitemapIndex = asyncHandler(async (_req, res) => xml(res, await Catalog.sitemapIndex()));
export const sitemapFile = asyncHandler(async (req, res) => xml(res, await Catalog.sitemapFile(req.params.name.replace(/\.xml$/, ''))));
export const prerenderPaths = asyncHandler(async (_req, res) => res.json({ paths: await Catalog.prerenderPaths() }));

export const instantQuote = asyncHandler(async (req, res) => res.json(await Instant.quoteTrip(req.validated.body)));
export const instantBook = asyncHandler(async (req, res) => res.status(201).json(await Instant.bookInstant(req.validated.body, req.user)));
export const instantOrder = asyncHandler(async (req, res) => {
  const { bookingId, user } = await Instant.buyerFromPayToken(req.validated.body.payToken);
  res.json(await PaymentService.createRazorpayOrder({ bookingId, purpose: 'advance', user }));
});
export const instantVerify = asyncHandler(async (req, res) => {
  const { payToken, ...payment } = req.validated.body;
  const row = await Payment.findOne({ razorpayOrderId: payment.razorpay_order_id }).select('bookingId').lean();
  if (!row) throw new ApiError(404, 'Payment order not found');
  const { user } = await Instant.buyerFromPayToken(payToken, String(row.bookingId));
  res.json(await PaymentService.verifyRazorpayPayment(payment, user));
});

export const adminCategories = asyncHandler(async (_req, res) => res.json({ items: await Catalog.adminCategories() }));
export const adminSaveCategory = asyncHandler(async (req, res) => res.json(await Catalog.saveCategory(req.params.id, req.validated.body, req.file)));
export const adminDeleteCategory = asyncHandler(async (req, res) => res.json(await Catalog.deleteCategory(req.params.id)));
export const adminCities = asyncHandler(async (req, res) => res.json(await Catalog.adminCities(req.query)));
export const adminSaveCity = asyncHandler(async (req, res) => res.json(await Catalog.saveCity(req.params.id, req.validated.body, req.file)));
export const adminDeleteCity = asyncHandler(async (req, res) => res.json(await Catalog.deleteCity(req.params.id)));
export const adminImportCities = asyncHandler(async (req, res) => res.json(await Catalog.importCities(req.validated.body.rows)));
