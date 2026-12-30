/**
 * Adds a cover photo to the older articles that have none, in the database set in MONGODB_URI.
 * An article that already has a photo is never changed.
 *
 *   npm run blogs:images            shows what would change
 *   npm run blogs:images -- --save  saves the photos
 */
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { BlogPost } from '../src/models/BlogPost.js';
import { BLOG_IMAGES } from './data/blog-images.js';

dotenv.config();

const noPhoto = { $or: [{ 'featuredImage.url': { $in: ['', null] } }, { featuredImage: null }] };

const run = async () => {
  const save = process.argv.includes('--save');
  await connectDB();
  let changed = 0;
  for (const [slug, photo, alt] of BLOG_IMAGES) {
    const url = `/images/${photo}.webp`;
    const filter = { slug, ...noPhoto };
    const done = save
      ? (await BlogPost.updateOne(filter, { $set: { featuredImage: { url, publicId: '', alt } } }, { timestamps: false })).modifiedCount
      : await BlogPost.countDocuments(filter);
    changed += done;
    console.log(`${done ? (save ? 'Added' : 'Would add') : 'Skipped'}: ${slug} ${url}`);
  }
  console.log(`${save ? 'Photos added' : 'Photos to add'}: ${changed}. Articles still without a photo: ${await BlogPost.countDocuments(noPhoto)}`);
};

run()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
