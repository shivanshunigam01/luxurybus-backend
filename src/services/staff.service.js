import { Lead } from '../models/Lead.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { hashPassword } from '../utils/password.js';
import { writeAudit } from './audit.service.js';

const toStaff = (u, leads = 0) => ({
  id: String(u._id), name: u.name, email: u.email, phone: u.phone || '', designation: u.designation || '', blocked: !!u.blocked, leads, joinedAt: u.createdAt,
});

export const listStaff = async () => {
  const [staff, counts] = await Promise.all([
    User.find({ role: 'staff' }).select('-passwordHash').sort({ blocked: 1, name: 1 }).lean(),
    Lead.aggregate([{ $match: { 'crm.assignedTo': { $ne: null } } }, { $group: { _id: '$crm.assignedTo', n: { $sum: 1 } } }]),
  ]);
  const byId = new Map(counts.map((c) => [String(c._id), c.n]));
  return { staff: staff.map((u) => toStaff(u, byId.get(String(u._id)) || 0)) };
};

export const createStaff = async (admin, { email, password, ...rest }) => {
  const address = email.toLowerCase();
  if (await User.exists({ email: address })) throw new ApiError(409, 'This email already has an account. Please use another email for the staff member.');
  const user = await User.create({ ...rest, email: address, passwordHash: await hashPassword(password), role: 'staff' });
  await writeAudit({ actorId: admin.sub, actorRole: 'admin', action: 'staff.create', entityType: 'User', entityId: user._id, message: `Added staff member ${user.name}` });
  return toStaff(user);
};

export const updateStaff = async (admin, id, { password, ...changes }) => {
  const user = await User.findOne({ _id: id, role: 'staff' });
  if (!user) throw new ApiError(404, 'Staff member not found');
  Object.assign(user, changes);
  if (password) {
    user.passwordHash = await hashPassword(password);
    // Signs the person out everywhere, so an old password or phone stops working at once.
    user.sessionsValidFrom = new Date();
  }
  await user.save();
  const what = [...Object.keys(changes), ...(password ? ['password'] : [])].join(', ');
  await writeAudit({ actorId: admin.sub, actorRole: 'admin', action: 'staff.update', entityType: 'User', entityId: user._id, message: `Updated ${user.name}: ${what}` });
  return toStaff(user);
};
