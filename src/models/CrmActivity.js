import mongoose from 'mongoose';

/** One line in the history of a lead: a call, a note, or a change made by staff. */
export const CONTACT_TYPES = ['call', 'whatsapp', 'email', 'meeting', 'note'];

const schema = new mongoose.Schema(
  {
    leadId: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead', required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: [...CONTACT_TYPES, 'update', 'assignment', 'booking'], required: true },
    note: { type: String, default: '' },
    nextFollowUpAt: { type: Date, default: null },
  },
  { timestamps: true },
);

schema.index({ leadId: 1, createdAt: -1 });
schema.index({ userId: 1, createdAt: -1 });

export const CrmActivity = mongoose.model('CrmActivity', schema);
