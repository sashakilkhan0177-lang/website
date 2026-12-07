/**
 * SEO, Static Uploads & Favicon Routes (`server/routes/seoRoutes.ts`)
 */
import fs from 'fs';
import path from 'path';
import type { Express } from 'express';
import { db } from '../db';
import { categoryRepository, productRepository, resolveActiveStorageMode } from '../repositories';
import { escapeXmlText, getSafeBaseUrl, UPLOAD_MIME_BY_EXT } from '../utils';

const UPLOADS_DIR = path.resolve(process.cwd(), 'data', 'uploads');

export function registerSeoAndStaticRoutes(app: Express): void {
  app.get('/favicon.ico', (_req, res) => {
    const crestPath = path.resolve(process.cwd(), 'public', 'assets', 'aistudio', 'brelvano-crest.png');
    if (fs.existsSync(crestPath)) {
      res.type('image/png').sendFile(crestPath);
      return;
    }
    res.status(204).end();
  });

  app.get('/robots.txt', (req, res) => {
    const baseUrl = getSafeBaseUrl(req);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.type('text/plain').send(
      [
        'User-agent: *',
        'Allow: /',
        'Disallow: /admin',
        'Disallow: /account',
        'Disallow: /checkout',
        'Disallow: /api/',
        `Sitemap: ${baseUrl}/sitemap.xml`,
        '',
      ].join('\n'),
    );
  });

  app.get('/sitemap.xml', async (req, res) => {
    const baseUrl = getSafeBaseUrl(req);
    const today = new Date().toISOString().slice(0, 10);

    let activeCategories: Array<{ slug: string }> = [];
    let activeProducts: Array<{ slug: string; updatedAt?: string; createdAt?: string }> = [];

    try {
      await db.ensureInitialized();
      if (resolveActiveStorageMode() !== 'unavailable') {
        const [cats, prods] = await Promise.all([
          categoryRepository.findAll({ activeOnly: true }),
          productRepository.findAll({ activeOnly: true }),
        ]);
        activeCategories = cats;
        activeProducts = prods;
      }
    } catch {
      // Fall back to base static URLs if database is temporarily unavailable
    }

    const urls: Array<{ loc: string; lastmod: string; changefreq: string; priority: string }> = [
      { loc: `${baseUrl}/`, lastmod: today, changefreq: 'daily', priority: '1.0' },
      { loc: `${baseUrl}/shop`, lastmod: today, changefreq: 'daily', priority: '0.9' },
      { loc: `${baseUrl}/track-order`, lastmod: today, changefreq: 'monthly', priority: '0.5' },
      ...activeCategories.map((c) => ({
        loc: `${baseUrl}/category/${encodeURIComponent(c.slug)}`,
        lastmod: today,
        changefreq: 'weekly',
        priority: '0.85',
      })),
      ...activeProducts.map((p) => ({
        loc: `${baseUrl}/product/${encodeURIComponent(p.slug)}`,
        lastmod: (p.updatedAt || p.createdAt || today).slice(0, 10),
        changefreq: 'weekly',
        priority: '0.8',
      })),
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    (u) =>
      `  <url><loc>${escapeXmlText(u.loc)}</loc><lastmod>${escapeXmlText(u.lastmod)}</lastmod><changefreq>${u.changefreq}</changefreq><priority>${u.priority}</priority></url>`,
  )
  .join('\n')}
</urlset>`;
    res.setHeader('Cache-Control', 'public, max-age=1800');
    res.type('application/xml').send(xml);
  });

  app.get('/uploads/:filename', (req, res) => {
    const filename = String(req.params.filename || '');
    const match = /^img-[a-f0-9-]+\.(png|jpg|webp|gif)$/.exec(filename);
    if (!match) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    const resolved = path.resolve(UPLOADS_DIR, filename);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    const ext = match[1];
    res.setHeader('Content-Type', UPLOAD_MIME_BY_EXT[ext] || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(resolved);
  });
}
