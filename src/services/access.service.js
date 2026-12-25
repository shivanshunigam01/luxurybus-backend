import { B2BEmployee } from '../models/B2BEmployee.js';

const same = (a, b) => Boolean(a && b) && String(a) === String(b);

/** A corporate user may act for the company only while it still lists them as active. */
const isActiveCompanyUser = async (user, companyId) =>
  user.role === 'b2b' &&
  same(user.companyId, companyId) &&
  !(await B2BEmployee.exists({ companyId, userId: user.sub, status: 'inactive' }));

/** Paying for or viewing a booking as its buyer. */
export const canAccessBooking = async (user, booking) => {
  if (user.role === 'customer') return same(booking.customerId, user.sub);
  return isActiveCompanyUser(user, booking.companyId);
};

export const canViewVoucher = async (user, booking) =>
  user.role === 'admin' ||
  (user.role === 'vendor' && same(booking.vendorId, user.vendorId)) ||
  canAccessBooking(user, booking);

/** Vendors are left out on purpose: the invoice is between the platform and the buyer. */
export const canViewInvoice = async (user, invoice) => user.role === 'admin' || canAccessBooking(user, invoice);
