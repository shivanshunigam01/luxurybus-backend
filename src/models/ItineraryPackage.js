import mongoose from 'mongoose';

const photo = new mongoose.Schema({ url: { type: String, default: '' }, publicId: { type: String, default: '' } }, { _id: false });
const day = new mongoose.Schema({ title: { type: String, default: '' }, points: { type: [String], default: [] } }, { _id: false });

const schema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    shortDescription: { type: String, default: '' },
    overview: { type: String, default: '' },
    pickupLocation: { type: String, required: true },
    dropLocation: { type: String, required: true },
    departure: { type: String, default: '' },
    vehicle: { type: String, default: '' },
    days: { type: Number, default: 1 },
    nights: { type: Number, default: 0 },
    price: { type: Number, required: true, min: 0 },
    /** Shown crossed out beside the price. */
    originalPrice: { type: Number, default: null },
    priceUnit: { type: String, enum: ['person', 'group'], default: 'person' },
    cover: { type: photo, default: () => ({}) },
    gallery: { type: [photo], default: [] },
    itinerary: { type: [day], default: [] },
    inclusions: { type: [String], default: [] },
    exclusions: { type: [String], default: [] },
    terms: { type: [String], default: [] },
    metaTitle: { type: String, default: '' },
    metaDescription: { type: String, default: '' },
    featured: { type: Boolean, default: false },
    sortOrder: { type: Number, default: 100 },
    status: { type: String, enum: ['draft', 'published'], default: 'draft', index: true },
  },
  { timestamps: true },
);

export const ItineraryPackage = mongoose.model('ItineraryPackage', schema);
