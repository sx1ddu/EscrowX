import mongoose from 'mongoose';
import { paiseField } from './_fields.js';

const productSchema = new mongoose.Schema(
  {
    seller: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: String, required: true, trim: true, maxLength: 100 },
    description: { type: String, required: true, maxLength: 2000 },
    priceInPaise: paiseField({ min: 100, max: 1_000_000_000, required: true }),
    category: {
      type: String,
      required: true,
      enum: ['Electronics', 'Clothing', 'Books', 'Furniture', 'Vehicles', 'Other'],
    },
    condition: { type: String, enum: ['new', 'like-new', 'good', 'fair'], default: 'good' },
    images: [{ url: String, publicId: String }],
    location: { city: String, state: String, pincode: String },
    status: {
      type: String,
      enum: ['active', 'sold', 'paused', 'deleted'],
      default: 'active',
    },
    views: { type: Number, default: 0 },
    aiDescription: { type: String },
    aiDescriptionStatus: {
      type: String,
      enum: ['none', 'pending', 'ready', 'failed'],
      default: 'none',
    },
    isFeatured: { type: Boolean, default: false },
    tags: [String],
  },
  { timestamps: true }
);

productSchema.index({ title: 'text', description: 'text', tags: 'text' });
productSchema.index({ category: 1, status: 1, priceInPaise: 1 });
productSchema.index({ seller: 1, status: 1, createdAt: -1 });
productSchema.index({ status: 1, createdAt: -1 });

export default mongoose.model('Product', productSchema);
