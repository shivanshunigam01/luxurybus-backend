/**
 * Adds the articles in scripts/data/blogs to the database set in MONGODB_URI.
 * An article whose web address already exists is skipped, so nothing you edited in admin is overwritten.
 *
 *   npm run blogs:add              saves them as drafts
 *   npm run blogs:add -- --publish puts them live at once
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { BlogPost } from '../src/models/BlogPost.js';
import { BlogCategory } from '../src/models/BlogCategory.js';
import { BlogTag } from '../src/models/BlogTag.js';
import { createBlogPost } from '../src/services/content.service.js';

dotenv.config();

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data', 'blogs');
const list = (value = '') => value.split(',').map((s) => s.trim()).filter(Boolean);

const readArticle = (file) => {
  const [head, ...rest] = fs.readFileSync(path.join(dir, file), 'utf8').replace(/\r\n/g, '\n').split('\n---\n');
  const fields = Object.fromEntries(head.split('\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]));
  return { ...fields, slug: path.basename(file, '.md'), content: rest.join('\n---\n').trim() };
};

/** "slug|Name" pairs: uses the existing category or tag, and creates it only when missing. */
const idFor = async (Model, pair) => {
  const [slug, name] = pair.split('|');
  const row = (await Model.findOne({ slug })) ?? (await Model.create({ slug, name }));
  return row._id;
};

const run = async () => {
  const status = process.argv.includes('--publish') ? 'published' : 'draft';
  await connectDB();
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.md'))) {
    const a = readArticle(file);
    if (await BlogPost.exists({ slug: a.slug })) {
      console.log(`Skipped, already there: ${a.slug}`);
      continue;
    }
    const tagIds = [];
    for (const tag of list(a.tags)) tagIds.push(await idFor(BlogTag, tag));
    await createBlogPost({
      title: a.title,
      slug: a.slug,
      excerpt: a.excerpt,
      content: a.content,
      metaTitle: a.metaTitle,
      metaDescription: a.metaDescription,
      keywords: list(a.keywords),
      author: { name: 'Kartar Travels Editorial', avatarUrl: '' },
      categoryIds: [await idFor(BlogCategory, a.category)],
      tagIds,
      featuredImage: { url: a.image, publicId: '', alt: a.alt },
      status,
    });
    console.log(`Added as ${status}: ${a.slug}`);
  }
};

run()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
