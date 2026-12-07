import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Pool } from 'pg';

function hashPassword(password) {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(`scrypt:${salt}:${derivedKey.toString('hex')}`);
    });
  });
}

async function seed() {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error('DATABASE_URL is missing in .env');
  }

  const pool = new Pool({ connectionString });
  try {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf-8');
    await pool.query(schemaSql);

    const adminHash = await hashPassword('Admin123!');
    const clientHash = await hashPassword('Client123!');

    const adminRes = await pool.query(
      `INSERT INTO users (email, password_hash, full_name, role)
       VALUES ($1, $2, $3, 'admin')
       ON CONFLICT (email) DO UPDATE
         SET password_hash = EXCLUDED.password_hash,
             role = 'admin'
       RETURNING id, email, role`,
      ['admin@flowergarden.id', adminHash, 'Studio Admin'],
    );

    const clientRes = await pool.query(
      `INSERT INTO users (email, password_hash, full_name, role)
       VALUES ($1, $2, $3, 'user')
       ON CONFLICT (email) DO UPDATE
         SET password_hash = EXCLUDED.password_hash,
             role = 'user'
       RETURNING id, email, role`,
      ['client@flowergarden.id', clientHash, 'Raka & Kirana'],
    );

    const clientUser = clientRes.rows[0];
    await pool.query(
      `INSERT INTO invitations (
         user_id, slug, title, template_id, theme_preset, status,
         groom_name, groom_full_name, bride_name, bride_full_name,
         event_date, event_time, location, maps_url, hashtag, footer_text
       )
       VALUES (
         $1, 'raka-kirana', 'Pernikahan Raka & Kirana', 'royal-heirloom', 'gold', 'published',
         'Raka', 'Raka Pratama Wijaya', 'Kirana', 'Kirana Larasati Putri',
         '2026-10-18', '09:00 WIB', 'Pendopo Taman Sari, Yogyakarta', 'https://maps.google.com',
         '#RakaKirana2026', 'With Love, Raka & Kirana'
       )
       ON CONFLICT (slug) DO NOTHING`,
      [clientUser.id],
    );

    console.log('Seeded admin:', adminRes.rows[0].email, '(password: Admin123!)');
    console.log('Seeded client:', clientUser.email, '(password: Client123!, slug: /raka-kirana)');
  } finally {
    await pool.end();
  }
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
