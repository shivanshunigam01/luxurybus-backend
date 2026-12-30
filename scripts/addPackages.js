/**
 * Adds the starter trips in scripts/data/packages.js to the database set in MONGODB_URI.
 * A package whose web address already exists is skipped, so nothing you edited in admin is overwritten.
 *
 *   npm run packages:add              saves them as drafts, so you can set your price first
 *   npm run packages:add -- --publish puts them live at once
 */
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { ItineraryPackage } from '../src/models/ItineraryPackage.js';
import { PACKAGES } from './data/packages.js';

dotenv.config();

const run = async () => {
  const status = process.argv.includes('--publish') ? 'published' : 'draft';
  await connectDB();
  for (const row of PACKAGES) {
    const exists = await ItineraryPackage.exists({ slug: row.slug });
    if (!exists) await ItineraryPackage.create({ ...row, status });
    console.log(`${exists ? 'Skipped, already there' : `Added as ${status}`}: ${row.title}`);
  }
};

run()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
