const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

let dbDriver = null;
let isPg = false;

// Determine database type
if (process.env.DATABASE_URL) {
  isPg = true;
  const { Pool } = require('pg');
  dbDriver = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
  });
  console.log('[DB] Configured for PostgreSQL');
} else {
  const sqlite3 = require('sqlite3').verbose();
  const dataDir = path.join(__dirname, 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const dbPath = path.join(dataDir, 'weeinfo.db');
  dbDriver = new sqlite3.Database(dbPath);
  console.log(`[DB] Configured for SQLite at ${dbPath}`);
}

// Convert ? placeholders to $1, $2... for PostgreSQL if needed
function convertPlaceholders(sql) {
  if (!isPg) return sql;
  let index = 1;
  return sql.replace(/\?/g, () => `$${index++}`);
}

// Database Helper Methods
async function query(sql, params = []) {
  if (isPg) {
    const formattedSql = convertPlaceholders(sql);
    const res = await dbDriver.query(formattedSql, params);
    return res.rows;
  } else {
    return new Promise((resolve, reject) => {
      dbDriver.all(sql, params, (err, rows) => {
        if (err) reject(err);
        else resolve(rows || []);
      });
    });
  }
}

async function get(sql, params = []) {
  if (isPg) {
    const formattedSql = convertPlaceholders(sql);
    const res = await dbDriver.query(formattedSql, params);
    return res.rows[0] || null;
  } else {
    return new Promise((resolve, reject) => {
      dbDriver.get(sql, params, (err, row) => {
        if (err) reject(err);
        else resolve(row || null);
      });
    });
  }
}

async function run(sql, params = []) {
  if (isPg) {
    let formattedSql = convertPlaceholders(sql);
    // Add RETURNING * if INSERT for postgres
    if (/^\s*INSERT/i.test(formattedSql) && !/RETURNING/i.test(formattedSql)) {
      formattedSql += ' RETURNING *';
    }
    const res = await dbDriver.query(formattedSql, params);
    return {
      id: res.rows && res.rows[0] && res.rows[0].id ? res.rows[0].id : null,
      changes: res.rowCount
    };
  } else {
    return new Promise((resolve, reject) => {
      dbDriver.run(sql, params, function (err) {
        if (err) reject(err);
        else resolve({ id: this.lastID, changes: this.changes });
      });
    });
  }
}

async function init() {
  const autoInc = isPg ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
  const textType = 'TEXT';
  const intType = isPg ? 'INTEGER' : 'INTEGER';
  const timeType = isPg ? 'TIMESTAMP DEFAULT CURRENT_TIMESTAMP' : 'DATETIME DEFAULT CURRENT_TIMESTAMP';

  // 1. Users Table
  await run(`
    CREATE TABLE IF NOT EXISTS users (
      id ${autoInc},
      email ${textType} UNIQUE NOT NULL,
      password ${textType} NOT NULL,
      name ${textType},
      created_at ${timeType}
    )
  `);

  // Seed default admin if missing
  const adminUser = await get(`SELECT * FROM users WHERE email = ?`, ['admin@weeinfo.in']);
  if (!adminUser) {
    const defaultHash = await bcrypt.hash('admin123', 10);
    await run(`INSERT INTO users (email, password, name) VALUES (?, ?, ?)`, [
      'admin@weeinfo.in',
      defaultHash,
      'Weeinfo Admin'
    ]);
    console.log('[DB] Created default admin user: admin@weeinfo.in / admin123');
  }

  // 2. Leads Table
  await run(`
    CREATE TABLE IF NOT EXISTS leads (
      id ${autoInc},
      name ${textType} NOT NULL,
      email ${textType} NOT NULL,
      phone ${textType} NOT NULL,
      service ${textType},
      message ${textType},
      status ${textType} DEFAULT 'New',
      created_at ${timeType}
    )
  `);

  // 3. SEO Pages Table
  await run(`
    CREATE TABLE IF NOT EXISTS seo_pages (
      id ${autoInc},
      page_name ${textType} UNIQUE NOT NULL,
      page_url ${textType} NOT NULL,
      meta_title ${textType},
      meta_description ${textType},
      meta_keywords ${textType},
      canonical_url ${textType},
      og_image ${textType},
      og_image_alt ${textType},
      updated_at ${timeType}
    )
  `);

  // Seed default SEO records for existing pages if missing
  const defaultPages = [
    { name: 'Home Page', url: '/', title: 'Wee Info Tech | Digital Transformation & Mobile App Development', desc: 'Enterprise turnkey platforms, custom mobile apps, cloud ERP, and AI platforms.', keywords: 'Wee Info Tech, Mobile App Development, Digital Transformation', canonical: 'https://weeinfo.in/' },
    { name: 'Terms of Service', url: '/terms.html', title: 'Terms of Service | Wee Info Tech', desc: 'Terms and conditions for using Wee Info Tech services.', keywords: 'Terms of Service, Wee Info Tech', canonical: 'https://weeinfo.in/terms.html' },
    { name: 'Privacy Policy', url: '/privacy.html', title: 'Privacy Policy | Wee Info Tech', desc: 'Privacy policy for Wee Info Tech visitors and clients.', keywords: 'Privacy Policy, Wee Info Tech', canonical: 'https://weeinfo.in/privacy.html' }
  ];

  for (const page of defaultPages) {
    const existing = await get(`SELECT * FROM seo_pages WHERE page_name = ?`, [page.name]);
    if (!existing) {
      await run(`
        INSERT INTO seo_pages (page_name, page_url, meta_title, meta_description, meta_keywords, canonical_url, og_image, og_image_alt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        page.name,
        page.url,
        page.title,
        page.desc,
        page.keywords,
        page.canonical,
        '/assets/wee_infotech_logo.png',
        'Wee Info Tech Logo'
      ]);
    }
  }

  // 4. General Blogs Table
  await run(`
    CREATE TABLE IF NOT EXISTS blogs (
      id ${autoInc},
      title ${textType} NOT NULL,
      slug ${textType} UNIQUE NOT NULL,
      meta_title ${textType},
      meta_description ${textType},
      meta_keywords ${textType},
      breadcrumb ${textType},
      description ${textType},
      content ${textType},
      image ${textType},
      image_alt ${textType},
      featured_image ${textType},
      og_image ${textType},
      og_image_alt ${textType},
      author ${textType} DEFAULT 'Wee Info Tech Team',
      read_time ${textType} DEFAULT '5 min read',
      category ${textType} DEFAULT 'General',
      status ${textType} DEFAULT 'Published',
      is_active ${intType} DEFAULT 1,
      published_at ${timeType},
      created_at ${timeType},
      updated_at ${timeType}
    )
  `);

  // 5. Service Blogs Table
  await run(`
    CREATE TABLE IF NOT EXISTS service_blogs (
      id ${autoInc},
      title ${textType} NOT NULL,
      slug ${textType} UNIQUE NOT NULL,
      meta_title ${textType},
      meta_description ${textType},
      meta_keywords ${textType},
      breadcrumb ${textType},
      intro ${textType},
      content ${textType},
      image ${textType},
      image_alt ${textType},
      featured_image ${textType},
      og_image ${textType},
      og_image_alt ${textType},
      author ${textType} DEFAULT 'Wee Info Tech Solutions',
      duration ${textType} DEFAULT '6 min read',
      service_category ${textType} DEFAULT 'Mobile Apps',
      related_service ${textType},
      cta_text ${textType} DEFAULT 'Schedule a Technical Discovery Call',
      cta_link ${textType} DEFAULT '/#contact',
      status ${textType} DEFAULT 'Published',
      is_active ${intType} DEFAULT 1,
      published_at ${timeType},
      created_at ${timeType},
      updated_at ${timeType}
    )
  `);

  // 6. News Articles Table
  await run(`
    CREATE TABLE IF NOT EXISTS news (
      id ${autoInc},
      title ${textType} NOT NULL,
      slug ${textType} UNIQUE NOT NULL,
      meta_title ${textType},
      meta_description ${textType},
      meta_keywords ${textType},
      breadcrumb ${textType},
      summary ${textType},
      content ${textType},
      image ${textType},
      image_alt ${textType},
      featured_image ${textType},
      og_image ${textType},
      og_image_alt ${textType},
      author ${textType} DEFAULT 'Wee Info Tech Newsroom',
      category ${textType} DEFAULT 'Company News',
      source_url ${textType},
      status ${textType} DEFAULT 'Published',
      is_active ${intType} DEFAULT 1,
      published_at ${timeType},
      created_at ${timeType},
      updated_at ${timeType}
    )
  `);

  // 7. FAQs Table
  await run(`
    CREATE TABLE IF NOT EXISTS faqs (
      id ${autoInc},
      question ${textType} NOT NULL,
      answer ${textType} NOT NULL,
      service ${textType} DEFAULT 'General',
      is_active ${intType} DEFAULT 1,
      display_order ${intType} DEFAULT 0,
      created_at ${timeType}
    )
  `);

  // Seed sample FAQs if empty
  const faqCount = await get(`SELECT COUNT(*) as count FROM faqs`);
  const count = faqCount ? parseInt(faqCount.count || faqCount['count(*)'] || 0) : 0;
  if (count === 0) {
    const sampleFaqs = [
      { q: 'What mobile app development frameworks does Wee Info Tech specialize in?', a: 'We specialize in Flutter cross-platform mobile app engineering as well as native Android (Kotlin) and iOS (Swift) architectures with cloud backends.', service: 'Mobile App Development' },
      { q: 'Can turnkey SaaS platforms like MotoSaaS or ConnectAI be fully customized?', a: 'Yes! All our turnkey platforms can be customized to match your corporate branding, business workflow, payment gateway preferences, and third-party API integrations.', service: 'Turnkey SaaS' },
      { q: 'How does lead management work for website visitors?', a: 'All form submissions are encrypted and instantly logged into your Weeinfo Admin Dashboard with lead status tracking (New, Contacted, Converted) and one-click CSV export.', service: 'General' }
    ];
    for (let i = 0; i < sampleFaqs.length; i++) {
      await run(`INSERT INTO faqs (question, answer, service, display_order) VALUES (?, ?, ?, ?)`, [
        sampleFaqs[i].q, sampleFaqs[i].a, sampleFaqs[i].service, i + 1
      ]);
    }
  }

  // 8. Settings Table
  await run(`
    CREATE TABLE IF NOT EXISTS settings (
      key ${textType} PRIMARY KEY,
      value ${textType}
    )
  `);

  // Seed default OG image setting
  const defaultOg = await get(`SELECT * FROM settings WHERE key = ?`, ['default_og_image']);
  if (!defaultOg) {
    await run(`INSERT INTO settings (key, value) VALUES (?, ?)`, ['default_og_image', '/assets/wee_infotech_logo.png']);
    await run(`INSERT INTO settings (key, value) VALUES (?, ?)`, ['default_og_image_alt', 'Wee Info Tech Enterprise Digital Platforms']);
  }

  console.log('[DB] Database tables initialized successfully.');
}

module.exports = {
  query,
  get,
  run,
  init
};
