import mongoose from 'mongoose';

/** Sales follow-up data. It is left out of normal reads, so vendors and customers never receive it. */
export const LEAD_STAGES = ['new', 'contacted', 'follow_up', 'negotiating', 'lost'];
const crmSchema = new mongoose.Schema(
  {
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    assignedAt: { type: Date, default: null },
    stage: { type: String, enum: LEAD_STAGES, default: 'new' },
    budget: { type: Number, default: null },
    dealValue: { type: Number, default: null },
    nextFollowUpAt: { type: Date, default: null },
    lastContactAt: { type: Date, default: null },
    lostReason: { type: String, default: '' },
  },
  { _id: false },
);

const schema = new mongoose.Schema({
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'B2BCompany', default: null, index: true },
  guestName: { type: String, default: '' },
  couponCode: { type: String, default: '' },
  guestEmail: { type: String, default: '' },
  guestPhone: { type: String, default: '' },
  pickup: { type: String, required: true },
  drop: { type: String, required: true },
  journeyDate: { type: String, required: true },
  journeyTime: { type: String, required: true },
  returnDate: { type: String, default: '' },
  passengers: { type: Number, required: true },
  busType: { type: String, default: '' },
  acPreference: { type: String, default: '' },
  purpose: { type: String, default: '' },
  notes: { type: String, default: '' },
  acceptedQuoteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Quote', default: null },
  /** Set when the trip was booked directly at an online fare, so operators are not asked to quote. */
  directBookingId: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', default: null },
  source: { type: String, enum: ['form', 'chatbot', 'instant', 'crm', 'package'], default: 'form' },
  packageId: { type: mongoose.Schema.Types.ObjectId, ref: 'ItineraryPackage', default: null },
  crm: { type: crmSchema, default: () => ({}), select: false },
  rejectedByVendorIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Vendor' }]
}, { timestamps: true });
schema.index({ 'crm.assignedTo': 1, createdAt: -1 });
schema.index({ customerId: 1 });
export const Lead = mongoose.model('Lead', schema);
