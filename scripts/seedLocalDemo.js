/**
 * Creates one admin, three vendors, one company and one customer for testing on your own computer.
 * Run: npm run seed:local   It refuses to touch any database that is not on this computer.
 */
import { env } from '../src/config/env.js';
import { connectDB } from '../src/config/db.js';
import { B2BCompany } from '../src/models/B2BCompany.js';
import { B2BEmployee } from '../src/models/B2BEmployee.js';
import { User } from '../src/models/User.js';
import { Vendor } from '../src/models/Vendor.js';
import { hashPassword } from '../src/utils/password.js';

const ACCOUNTS = [
  { role: 'admin', name: 'Local Admin', email: 'admin@local.test', phone: '9000000001', password: 'LocalAdmin#1' },
  { role: 'vendor', name: 'Local Vendor', email: 'vendor@local.test', phone: '9000000002', password: 'LocalVendor#1', company: 'Local Test Travels', city: 'Chandigarh', state: 'Punjab' },
  { role: 'vendor', name: 'Second Vendor', email: 'vendor2@local.test', phone: '9000000004', password: 'LocalVendor#2', company: 'City Star Coaches', city: 'Chandigarh', state: 'Punjab' },
  { role: 'vendor', name: 'Third Vendor', email: 'vendor3@local.test', phone: '9000000005', password: 'LocalVendor#3', company: 'Hill Route Buses', city: 'Chandigarh', state: 'Punjab' },
  { role: 'b2b', name: 'Local Company User', email: 'company@local.test', phone: '9000000006', password: 'LocalCompany#1', company: 'Local Test Company' },
  { role: 'customer', name: 'Local Customer', email: 'customer@local.test', phone: '9000000003', password: 'LocalCustomer#1' },
];

if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(env.MONGODB_URI)) {
  console.error('Stopped: MONGODB_URI is not a local database.');
  process.exit(1);
}

await connectDB();
for (const { password, company, city, state, ...account } of ACCOUNTS) {
  const user = await User.findOneAndUpdate(
    { email: account.email },
    { $set: { ...account, passwordHash: await hashPassword(password) } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  if (account.role === 'vendor') {
    const vendor = await Vendor.findOneAndUpdate(
      { userId: user._id },
      { $set: { companyName: company, ownerName: account.name, city, state, status: 'active' } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    user.vendorId = vendor._id;
    await user.save();
  }
  if (account.role === 'b2b') {
    const record = await B2BCompany.findOneAndUpdate(
      { email: account.email },
      { $set: { companyName: company, phone: account.phone, status: 'active', defaultDiscountPercent: 5, primaryUserId: user._id } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    user.companyId = record._id;
    await user.save();
    await B2BEmployee.findOneAndUpdate(
      { userId: user._id },
      { $set: { companyId: record._id, name: account.name, email: account.email, phone: account.phone, department: 'Admin', status: 'active' } },
      { upsert: true, setDefaultsOnInsert: true },
    );
  }
  console.log('Ready:', account.role, account.email);
}
process.exit(0);
