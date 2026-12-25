import mongoose from 'mongoose';

const faqSchema = new mongoose.Schema(
  { question: { type: String, required: true }, answer: { type: String, required: true } },
  { _id: false },
);

/** bus: /luxury-bus-rental/... | service: /amarnath-yatra-bus-rental/... | car: /suv-taxi/... | car-service: /airport-taxi/... */
export const RENTAL_GROUPS = ['bus', 'service', 'car', 'car-service'];

const schema = new mongoose.Schema(
  {
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    name: { type: String, required: true, trim: true },
    group: { type: String, enum: RENTAL_GROUPS, default: 'bus', index: true },
    tagline: { type: String, default: '' },
    description: { type: String, default: '' },
    options: { type: [String], default: [] },
    features: { type: [String], default: [] },
    faqs: { type: [faqSchema], default: [] },
    imageUrl: { type: String, default: '' },
    imagePublicId: { type: String, default: '' },
    /** instant: fare shown and payable online. quote: the team replies with a price. */
    bookingMode: { type: String, enum: ['instant', 'quote'], default: 'instant' },
    metaTitle: { type: String, default: '' },
    metaDescription: { type: String, default: '' },
    keywords: { type: [String], default: [] },
    featured: { type: Boolean, default: false },
    sortOrder: { type: Number, default: 100 },
    status: { type: String, enum: ['active', 'hidden'], default: 'active', index: true },
  },
  { timestamps: true },
);
schema.index({ group: 1, status: 1, sortOrder: 1 });

export const RentalCategory = mongoose.model('RentalCategory', schema);
