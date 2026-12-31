const express = require('express');
const path = require('path');
const fs = require('fs');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const dotenv = require('dotenv');

dotenv.config();

const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'weeinfo_super_secret_jwt_key_2025';

// Middlewares
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Ensure upload directory exists
const uploadDir = path.join(__dirname, 'assets', 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// Serve uploaded assets
app.use('/assets/uploads', express.static(uploadDir));

// Configure Multer for local disk upload
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const ext = path.extname(file.originalname);
    cb(null, 'img-' + uniqueSuffix + ext);
  }
});
const upload = multer({ storage });

// Authentication Middleware
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) {
    return res.status(401).json({ success: false, error: 'Unauthorized access. Token required.' });
  }
  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({ success: false, error: 'Invalid or expired token.' });
    }
    req.user = user;
    next();
  });
}

// Utility: Reading Time Calculation
function calculateReadTime(text) {
  if (!text) return '3 min read';
  const words = text.replace(/<[^>]*>/g, '').split(/\s+/).length;
  const minutes = Math.ceil(words / 200);
  return `${minutes} min read`;
}

// Utility: Slugify
function slugify(text) {
  return text
    .toString()
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^\w\-]+/g, '')
    .replace(/\-\-+/g, '-');
}

// =========================================================================
// 1. PUBLIC API ROUTES
// =========================================================================

// Public Contact Form Submission
app.post('/api/leads', async (req, res) => {
  try {
    const { name, email, phone, service, message } = req.body;
    if (!name || !email || !phone) {
      return res.status(400).json({ success: false, error: 'Name, email, and phone number are required.' });
    }
    const result = await db.run(
      `INSERT INTO leads (name, email, phone, service, message, status) VALUES (?, ?, ?, ?, ?, 'New')`,
      [name, email, phone, service || 'General Inquiry', message || '']
    );
    res.json({ success: true, message: 'Enquiry submitted successfully.', leadId: result.id });
  } catch (err) {
    console.error('Lead error:', err);
    res.status(500).json({ success: false, error: 'Failed to submit enquiry.' });
  }
});

// Public FAQs list
app.get('/api/faqs/public', async (req, res) => {
  try {
    const faqs = await db.query(`SELECT * FROM faqs WHERE is_active = 1 ORDER BY display_order ASC, id DESC`);
    res.json({ success: true, data: faqs });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// =========================================================================
// 2. ADMIN AUTH ROUTES
// =========================================================================

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ success: false, error: 'Email and password required.' });
    }
    const user = await db.get(`SELECT * FROM users WHERE email = ?`, [email]);
    if (!user) {
      return res.status(401).json({ success: false, error: 'Invalid email or password.' });
    }
    const validPassword = await bcrypt.compare(password, user.password);
    if (!validPassword) {
      return res.status(401).json({ success: false, error: 'Invalid email or password.' });
    }
    const token = jwt.sign({ id: user.id, email: user.email, name: user.name }, JWT_SECRET, { expiresIn: '7d' });
    res.json({
      success: true,
      token,
      user: { id: user.id, email: user.email, name: user.name }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/auth/me', authenticateToken, (req, res) => {
  res.json({ success: true, user: req.user });
});

// =========================================================================
// 3. ADMIN DASHBOARD STATS
// =========================================================================

app.get('/api/dashboard/stats', authenticateToken, async (req, res) => {
  try {
    const totalLeadsRow = await db.get(`SELECT COUNT(*) as count FROM leads`);
    const todayLeadsRow = await db.get(`SELECT COUNT(*) as count FROM leads WHERE DATE(created_at) = CURRENT_DATE`);
    const totalGeneralBlogsRow = await db.get(`SELECT COUNT(*) as count FROM blogs WHERE status = 'Published' AND is_active = 1`);
    const totalServiceBlogsRow = await db.get(`SELECT COUNT(*) as count FROM service_blogs WHERE status = 'Published' AND is_active = 1`);
    const totalNewsRow = await db.get(`SELECT COUNT(*) as count FROM news WHERE status = 'Published' AND is_active = 1`);
    const recentLeads = await db.query(`SELECT * FROM leads ORDER BY id DESC LIMIT 5`);

    res.json({
      success: true,
      stats: {
        totalLeads: parseInt(totalLeadsRow.count || totalLeadsRow['count(*)'] || 0),
        todayLeads: parseInt(todayLeadsRow.count || todayLeadsRow['count(*)'] || 0),
        publishedGeneralBlogs: parseInt(totalGeneralBlogsRow.count || totalGeneralBlogsRow['count(*)'] || 0),
        publishedServiceBlogs: parseInt(totalServiceBlogsRow.count || totalServiceBlogsRow['count(*)'] || 0),
        publishedNews: parseInt(totalNewsRow.count || totalNewsRow['count(*)'] || 0)
      },
      recentLeads
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// =========================================================================
// 4. LEAD MANAGEMENT
// =========================================================================

app.get('/api/leads', authenticateToken, async (req, res) => {
  try {
    const { status, search } = req.query;
    let sql = `SELECT * FROM leads WHERE 1=1`;
    const params = [];

    if (status && status !== 'All') {
      sql += ` AND status = ?`;
      params.push(status);
    }
    if (search) {
      sql += ` AND (name LIKE ? OR email LIKE ? OR phone LIKE ? OR service LIKE ?)`;
      const term = `%${search}%`;
      params.push(term, term, term, term);
    }
    sql += ` ORDER BY id DESC`;

    const leads = await db.query(sql, params);
    res.json({ success: true, data: leads });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.put('/api/leads/:id/status', authenticateToken, async (req, res) => {
  try {
    const { status } = req.body;
    if (!['New', 'Contacted', 'Converted'].includes(status)) {
      return res.status(400).json({ success: false, error: 'Invalid status.' });
    }
    await db.run(`UPDATE leads SET status = ? WHERE id = ?`, [status, req.params.id]);
    res.json({ success: true, message: 'Status updated.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/leads/export/csv', authenticateToken, async (req, res) => {
  try {
    const leads = await db.query(`SELECT * FROM leads ORDER BY id DESC`);
    let csv = 'ID,Name,Email,Phone,Service,Status,Submission Date,Message\n';
    leads.forEach(l => {
      const msg = `"${(l.message || '').replace(/"/g, '""')}"`;
      csv += `${l.id},"${l.name}","${l.email}","${l.phone}","${l.service || ''}","${l.status}","${l.created_at}",${msg}\n`;
    });
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="weeinfo-leads.csv"');
    res.send(csv);
  } catch (err) {
    res.status(500).send('Error exporting CSV');
  }
});

// =========================================================================
// 5. SEO & WEBSITE MANAGEMENT
// =========================================================================

app.get('/api/seo', authenticateToken, async (req, res) => {
  try {
    const pages = await db.query(`SELECT * FROM seo_pages ORDER BY id ASC`);
    const defaultOg = await db.get(`SELECT value FROM settings WHERE key = 'default_og_image'`);
    const defaultOgAlt = await db.get(`SELECT value FROM settings WHERE key = 'default_og_image_alt'`);
    res.json({
      success: true,
      data: pages,
      defaultOgImage: defaultOg ? defaultOg.value : '/assets/wee_infotech_logo.png',
      defaultOgAlt: defaultOgAlt ? defaultOgAlt.value : 'Wee Info Tech'
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.put('/api/seo/:id', authenticateToken, async (req, res) => {
  try {
    const { meta_title, meta_description, meta_keywords, canonical_url, og_image, og_image_alt } = req.body;
    await db.run(
      `UPDATE seo_pages SET meta_title = ?, meta_description = ?, meta_keywords = ?, canonical_url = ?, og_image = ?, og_image_alt = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [meta_title, meta_description, meta_keywords, canonical_url, og_image, og_image_alt, req.params.id]
    );
    res.json({ success: true, message: 'SEO details updated.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/seo/default-og', authenticateToken, async (req, res) => {
  try {
    const { og_image, og_image_alt } = req.body;
    await db.run(`INSERT OR REPLACE INTO settings (key, value) VALUES ('default_og_image', ?)`, [og_image]);
    await db.run(`INSERT OR REPLACE INTO settings (key, value) VALUES ('default_og_image_alt', ?)`, [og_image_alt || 'Wee Info Tech']);
    res.json({ success: true, message: 'Default OG Image updated.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// =========================================================================
// 6. GENERAL BLOG MANAGEMENT
// =========================================================================

app.get('/api/blogs', async (req, res) => {
  try {
    const { status } = req.query;
    let sql = `SELECT * FROM blogs`;
    if (status && status !== 'All') {
      sql += ` WHERE status = '${status}'`;
    }
    sql += ` ORDER BY id DESC`;
    const blogs = await db.query(sql);
    res.json({ success: true, data: blogs });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/blogs/:id', async (req, res) => {
  try {
    const blog = await db.get(`SELECT * FROM blogs WHERE id = ?`, [req.params.id]);
    if (!blog) return res.status(404).json({ success: false, error: 'Blog not found' });
    res.json({ success: true, data: blog });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/blogs', authenticateToken, async (req, res) => {
  try {
    const {
      title, slug, meta_title, meta_description, meta_keywords, breadcrumb,
      description, content, featured_image, og_image, og_image_alt, author,
      category, status
    } = req.body;

    const finalSlug = slugify(slug || title);
    const readTime = calculateReadTime(content || description);

    const result = await db.run(`
      INSERT INTO blogs (
        title, slug, meta_title, meta_description, meta_keywords, breadcrumb,
        description, content, image, image_alt, featured_image, og_image, og_image_alt,
        author, read_time, category, status, published_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `, [
      title, finalSlug, meta_title || title, meta_description || description,
      meta_keywords, breadcrumb || `Home / Blog / ${title}`, description, content,
      featured_image, og_image_alt || title, featured_image, og_image || featured_image,
      og_image_alt || title, author || 'Wee Info Tech Team', readTime, category || 'General',
      status || 'Published'
    ]);

    res.json({ success: true, message: 'General blog post created.', id: result.id });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.put('/api/blogs/:id', authenticateToken, async (req, res) => {
  try {
    const {
      title, slug, meta_title, meta_description, meta_keywords, breadcrumb,
      description, content, featured_image, og_image, og_image_alt, author,
      category, status, is_active
    } = req.body;

    const finalSlug = slugify(slug || title);
    const readTime = calculateReadTime(content || description);

    await db.run(`
      UPDATE blogs SET
        title = ?, slug = ?, meta_title = ?, meta_description = ?, meta_keywords = ?,
        breadcrumb = ?, description = ?, content = ?, image = ?, featured_image = ?,
        og_image = ?, og_image_alt = ?, author = ?, read_time = ?, category = ?,
        status = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `, [
      title, finalSlug, meta_title, meta_description, meta_keywords,
      breadcrumb, description, content, featured_image, featured_image,
      og_image || featured_image, og_image_alt || title, author, readTime, category,
      status, is_active !== undefined ? is_active : 1, req.params.id
    ]);

    res.json({ success: true, message: 'General blog updated.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete('/api/blogs/:id', authenticateToken, async (req, res) => {
  try {
    await db.run(`DELETE FROM blogs WHERE id = ?`, [req.params.id]);
    res.json({ success: true, message: 'Blog deleted.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// =========================================================================
// 7. SERVICE BLOG MANAGEMENT
// =========================================================================

app.get('/api/service-blogs', async (req, res) => {
  try {
    const { status } = req.query;
    let sql = `SELECT * FROM service_blogs`;
    if (status && status !== 'All') {
      sql += ` WHERE status = '${status}'`;
    }
    sql += ` ORDER BY id DESC`;
    const blogs = await db.query(sql);
    res.json({ success: true, data: blogs });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/service-blogs', authenticateToken, async (req, res) => {
  try {
    const {
      title, slug, meta_title, meta_description, meta_keywords, breadcrumb,
      intro, content, featured_image, og_image, og_image_alt, author,
      duration, service_category, related_service, cta_text, cta_link, status
    } = req.body;

    const finalSlug = slugify(slug || title);
    const readDuration = duration || calculateReadTime(content || intro);

    const result = await db.run(`
      INSERT INTO service_blogs (
        title, slug, meta_title, meta_description, meta_keywords, breadcrumb,
        intro, content, featured_image, og_image, og_image_alt, author,
        duration, service_category, related_service, cta_text, cta_link, status, published_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `, [
      title, finalSlug, meta_title || title, meta_description || intro, meta_keywords,
      breadcrumb || `Home / Services / ${title}`, intro, content, featured_image,
      og_image || featured_image, og_image_alt || title, author || 'Wee Info Tech Solutions',
      readDuration, service_category || 'Mobile Apps', related_service || '', cta_text || 'Schedule Discovery Call',
      cta_link || '/#contact', status || 'Published'
    ]);

    res.json({ success: true, message: 'Service blog created.', id: result.id });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.put('/api/service-blogs/:id', authenticateToken, async (req, res) => {
  try {
    const {
      title, slug, meta_title, meta_description, meta_keywords, breadcrumb,
      intro, content, featured_image, og_image, og_image_alt, author,
      duration, service_category, related_service, cta_text, cta_link, status, is_active
    } = req.body;

    const finalSlug = slugify(slug || title);
    const readDuration = duration || calculateReadTime(content || intro);

    await db.run(`
      UPDATE service_blogs SET
        title = ?, slug = ?, meta_title = ?, meta_description = ?, meta_keywords = ?,
        breadcrumb = ?, intro = ?, content = ?, featured_image = ?, og_image = ?, og_image_alt = ?,
        author = ?, duration = ?, service_category = ?, related_service = ?, cta_text = ?, cta_link = ?,
        status = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `, [
      title, finalSlug, meta_title, meta_description, meta_keywords,
      breadcrumb, intro, content, featured_image, og_image || featured_image, og_image_alt || title,
      author, readDuration, service_category, related_service, cta_text, cta_link,
      status, is_active !== undefined ? is_active : 1, req.params.id
    ]);

    res.json({ success: true, message: 'Service blog updated.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete('/api/service-blogs/:id', authenticateToken, async (req, res) => {
  try {
    await db.run(`DELETE FROM service_blogs WHERE id = ?`, [req.params.id]);
    res.json({ success: true, message: 'Service blog deleted.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// =========================================================================
// 8. NEWS MANAGEMENT
// =========================================================================

app.get('/api/news', async (req, res) => {
  try {
    const { status } = req.query;
    let sql = `SELECT * FROM news`;
    if (status && status !== 'All') {
      sql += ` WHERE status = '${status}'`;
    }
    sql += ` ORDER BY id DESC`;
    const newsList = await db.query(sql);
    res.json({ success: true, data: newsList });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/news', authenticateToken, async (req, res) => {
  try {
    const {
      title, slug, meta_title, meta_description, meta_keywords, breadcrumb,
      summary, content, featured_image, og_image, og_image_alt, author,
      category, source_url, status
    } = req.body;

    const finalSlug = slugify(slug || title);

    const result = await db.run(`
      INSERT INTO news (
        title, slug, meta_title, meta_description, meta_keywords, breadcrumb,
        summary, content, featured_image, og_image, og_image_alt, author,
        category, source_url, status, published_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `, [
      title, finalSlug, meta_title || title, meta_description || summary, meta_keywords,
      breadcrumb || `Home / News / ${title}`, summary, content, featured_image,
      og_image || featured_image, og_image_alt || title, author || 'Wee Info Tech Newsroom',
      category || 'Company News', source_url || '', status || 'Published'
    ]);

    res.json({ success: true, message: 'News article created.', id: result.id });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.put('/api/news/:id', authenticateToken, async (req, res) => {
  try {
    const {
      title, slug, meta_title, meta_description, meta_keywords, breadcrumb,
      summary, content, featured_image, og_image, og_image_alt, author,
      category, source_url, status, is_active
    } = req.body;

    const finalSlug = slugify(slug || title);

    await db.run(`
      UPDATE news SET
        title = ?, slug = ?, meta_title = ?, meta_description = ?, meta_keywords = ?,
        breadcrumb = ?, summary = ?, content = ?, featured_image = ?, og_image = ?, og_image_alt = ?,
        author = ?, category = ?, source_url = ?, status = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `, [
      title, finalSlug, meta_title, meta_description, meta_keywords,
      breadcrumb, summary, content, featured_image, og_image || featured_image, og_image_alt || title,
      author, category, source_url, status, is_active !== undefined ? is_active : 1, req.params.id
    ]);

    res.json({ success: true, message: 'News article updated.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete('/api/news/:id', authenticateToken, async (req, res) => {
  try {
    await db.run(`DELETE FROM news WHERE id = ?`, [req.params.id]);
    res.json({ success: true, message: 'News article deleted.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// =========================================================================
// 9. FAQ MANAGEMENT
// =========================================================================

app.get('/api/faqs', authenticateToken, async (req, res) => {
  try {
    const faqs = await db.query(`SELECT * FROM faqs ORDER BY display_order ASC, id DESC`);
    res.json({ success: true, data: faqs });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/faqs', authenticateToken, async (req, res) => {
  try {
    const { question, answer, service, is_active, display_order } = req.body;
    const result = await db.run(`INSERT INTO faqs (question, answer, service, is_active, display_order) VALUES (?, ?, ?, ?, ?)`, [
      question, answer, service || 'General', is_active !== undefined ? is_active : 1, display_order || 0
    ]);
    res.json({ success: true, message: 'FAQ created.', id: result.id });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.put('/api/faqs/:id', authenticateToken, async (req, res) => {
  try {
    const { question, answer, service, is_active, display_order } = req.body;
    await db.run(`UPDATE faqs SET question = ?, answer = ?, service = ?, is_active = ?, display_order = ? WHERE id = ?`, [
      question, answer, service, is_active !== undefined ? is_active : 1, display_order || 0, req.params.id
    ]);
    res.json({ success: true, message: 'FAQ updated.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete('/api/faqs/:id', authenticateToken, async (req, res) => {
  try {
    await db.run(`DELETE FROM faqs WHERE id = ?`, [req.params.id]);
    res.json({ success: true, message: 'FAQ deleted.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// =========================================================================
// 10. IMAGE UPLOADER (Cloudinary Cloud Storage & Local Fallback)
// =========================================================================

const cloudinary = require('cloudinary').v2;
if (process.env.CLOUDINARY_URL || process.env.CLOUDINARY_CLOUD_NAME) {
  if (process.env.CLOUDINARY_CLOUD_NAME) {
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET
    });
  }
  console.log('[Upload] Cloudinary image storage enabled.');
}

app.post('/api/upload', authenticateToken, upload.single('image'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ success: false, error: 'No image file uploaded.' });
  }

  // If Cloudinary is configured, upload to Cloudinary for permanent storage on Render
  if (process.env.CLOUDINARY_URL || process.env.CLOUDINARY_CLOUD_NAME) {
    try {
      const result = await new Promise((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream(
          { folder: 'weeinfo_assets' },
          (error, result) => {
            if (error) reject(error);
            else resolve(result);
          }
        );
        fs.createReadStream(req.file.path).pipe(uploadStream);
      });

      // Cleanup local temp file after cloud upload
      if (fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }

      return res.json({
        success: true,
        url: result.secure_url,
        filename: result.public_id,
        originalName: req.file.originalname
      });
    } catch (err) {
      console.error('Cloudinary upload error:', err);
      // Fallback to local url if Cloudinary error occurs
    }
  }

  // Default Local file storage
  const fileUrl = '/assets/uploads/' + req.file.filename;
  res.json({
    success: true,
    url: fileUrl,
    filename: req.file.filename,
    originalName: req.file.originalname
  });
});

// =========================================================================
// 11. AUTOMATED XML SITEMAP ROUTE
// =========================================================================

app.get('/sitemap.xml', async (req, res) => {
  try {
    const baseUrl = 'https://weeinfo.in';
    const blogs = await db.query(`SELECT slug, updated_at, published_at FROM blogs WHERE status = 'Published' AND is_active = 1`);
    const serviceBlogs = await db.query(`SELECT slug, updated_at, published_at FROM service_blogs WHERE status = 'Published' AND is_active = 1`);
    const newsList = await db.query(`SELECT slug, updated_at, published_at FROM news WHERE status = 'Published' AND is_active = 1`);

    let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
    xml += `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;

    // Static Pages
    const staticPages = [
      { url: '/', priority: '1.0', changefreq: 'daily' },
      { url: '/portfolio.html', priority: '0.9', changefreq: 'weekly' },
      { url: '/turfmate.html', priority: '0.9', changefreq: 'weekly' },
      { url: '/ominigo.html', priority: '0.9', changefreq: 'weekly' },
      { url: '/modern-flowers.html', priority: '0.9', changefreq: 'weekly' },
      { url: '/motobazaar.html', priority: '0.9', changefreq: 'weekly' },
      { url: '/tn-now.html', priority: '0.9', changefreq: 'weekly' },
      { url: '/blog', priority: '0.8', changefreq: 'daily' },
      { url: '/service-blog', priority: '0.8', changefreq: 'daily' },
      { url: '/news', priority: '0.8', changefreq: 'daily' },
      { url: '/terms.html', priority: '0.3', changefreq: 'monthly' },
      { url: '/privacy.html', priority: '0.3', changefreq: 'monthly' }
    ];

    staticPages.forEach(p => {
      xml += `  <url>\n    <loc>${baseUrl}${p.url}</loc>\n    <changefreq>${p.changefreq}</changefreq>\n    <priority>${p.priority}</priority>\n  </url>\n`;
    });

    // General Blogs
    blogs.forEach(b => {
      const date = (b.updated_at || b.published_at || new Date().toISOString()).split('T')[0];
      xml += `  <url>\n    <loc>${baseUrl}/blog/${b.slug}</loc>\n    <lastmod>${date}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.7</priority>\n  </url>\n`;
    });

    // Service Blogs
    serviceBlogs.forEach(b => {
      const date = (b.updated_at || b.published_at || new Date().toISOString()).split('T')[0];
      xml += `  <url>\n    <loc>${baseUrl}/service-blog/${b.slug}</loc>\n    <lastmod>${date}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.7</priority>\n  </url>\n`;
    });

    // News Articles
    newsList.forEach(n => {
      const date = (n.updated_at || n.published_at || new Date().toISOString()).split('T')[0];
      xml += `  <url>\n    <loc>${baseUrl}/news/${n.slug}</loc>\n    <lastmod>${date}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.7</priority>\n  </url>\n`;
    });

    xml += `</urlset>`;

    res.setHeader('Content-Type', 'text/xml');
    res.send(xml);
  } catch (err) {
    console.error('Sitemap generation error:', err);
    res.status(500).send('Error generating sitemap XML');
  }
});

// =========================================================================
// 12. DYNAMIC FRONTEND TEMPLATE ROUTING & HTML SERVING
// =========================================================================

// Read view templates into memory
const viewsDir = path.join(__dirname, 'views');

function renderTemplate(templateName, data) {
  const filePath = path.join(viewsDir, templateName);
  if (!fs.existsSync(filePath)) {
    return '<h1>Template Not Found</h1>';
  }
  let html = fs.readFileSync(filePath, 'utf8');

  // Simple string replacement for template parameters
  Object.keys(data).forEach(key => {
    const val = data[key] !== undefined && data[key] !== null ? data[key] : '';
    const regex = new RegExp(`{{\\s*${key}\\s*}}`, 'g');
    html = html.replace(regex, val);
  });
  return html;
}

// 1. General Blog Template Route (/blog/:slug)
app.get('/blog/:slug', async (req, res) => {
  try {
    const blog = await db.get(`SELECT * FROM blogs WHERE slug = ? AND status = 'Published' AND is_active = 1`, [req.params.slug]);
    if (!blog) {
      return res.status(404).sendFile(path.join(__dirname, 'index.html'));
    }

    // Fetch related general blogs
    const related = await db.query(`SELECT title, slug, featured_image, category, read_time FROM blogs WHERE id != ? AND status = 'Published' ORDER BY id DESC LIMIT 3`, [blog.id]);
    let relatedHtml = '';
    related.forEach(r => {
      relatedHtml += `
        <div class="blog-card" style="background:#0F102B; border:1px solid rgba(255,255,255,0.08); border-radius:12px; padding:1.25rem;">
          <img src="${r.featured_image || '/assets/wee_infotech_logo.png'}" alt="${r.title}" style="width:100%; height:160px; object-fit:cover; border-radius:8px; margin-bottom:1rem;">
          <span style="font-size:0.75rem; background:rgba(0,212,255,0.15); color:#00D4FF; padding:0.2rem 0.6rem; border-radius:4px; text-transform:uppercase; font-weight:600;">${r.category}</span>
          <h4 style="font-size:1.1rem; color:#FFF; margin:0.75rem 0 0.5rem 0;"><a href="/blog/${r.slug}" style="color:#FFF; text-decoration:none;">${r.title}</a></h4>
          <span style="color:var(--text-muted); font-size:0.85rem;"><i class="fa-regular fa-clock"></i> ${r.read_time}</span>
        </div>
      `;
    });

    const ogImg = blog.og_image || blog.featured_image || '/assets/wee_infotech_logo.png';
    const html = renderTemplate('general-blog-template.html', {
      TITLE: blog.title,
      META_TITLE: blog.meta_title || blog.title,
      META_DESC: blog.meta_description || blog.description || '',
      META_KEYWORDS: blog.meta_keywords || '',
      CANONICAL: `https://weeinfo.in/blog/${blog.slug}`,
      OG_IMAGE: ogImg,
      OG_IMAGE_ALT: blog.og_image_alt || blog.title,
      AUTHOR: blog.author || 'Wee Info Tech Team',
      DATE: (blog.published_at || '').split('T')[0] || (blog.created_at || '').split('T')[0],
      READ_TIME: blog.read_time || '5 min read',
      CATEGORY: blog.category || 'General',
      BREADCRUMB: blog.breadcrumb || `Home / Blog / ${blog.title}`,
      FEATURED_IMAGE: blog.featured_image || '/assets/wee_infotech_logo.png',
      CONTENT: blog.content || `<p>${blog.description || ''}</p>`,
      RELATED_BLOGS: relatedHtml || '<p style="color:var(--text-muted);">No related articles found.</p>'
    });

    res.send(html);
  } catch (err) {
    console.error(err);
    res.status(500).send('Error rendering blog post.');
  }
});

// 2. Service Blog Template Route (/service-blog/:slug)
app.get('/service-blog/:slug', async (req, res) => {
  try {
    const blog = await db.get(`SELECT * FROM service_blogs WHERE slug = ? AND status = 'Published' AND is_active = 1`, [req.params.slug]);
    if (!blog) {
      return res.status(404).sendFile(path.join(__dirname, 'index.html'));
    }

    const ogImg = blog.og_image || blog.featured_image || '/assets/wee_infotech_logo.png';
    const html = renderTemplate('service-blog-template.html', {
      TITLE: blog.title,
      META_TITLE: blog.meta_title || blog.title,
      META_DESC: blog.meta_description || blog.intro || '',
      META_KEYWORDS: blog.meta_keywords || '',
      CANONICAL: `https://weeinfo.in/service-blog/${blog.slug}`,
      OG_IMAGE: ogImg,
      OG_IMAGE_ALT: blog.og_image_alt || blog.title,
      AUTHOR: blog.author || 'Wee Info Tech Solutions',
      DATE: (blog.published_at || '').split('T')[0] || (blog.created_at || '').split('T')[0],
      DURATION: blog.duration || '6 min read',
      SERVICE_CATEGORY: blog.service_category || 'Mobile Apps',
      BREADCRUMB: blog.breadcrumb || `Home / Service Blog / ${blog.title}`,
      INTRO: blog.intro || '',
      FEATURED_IMAGE: blog.featured_image || '/assets/wee_infotech_logo.png',
      CONTENT: blog.content || '',
      RELATED_SERVICE: blog.related_service ? `<div style="background:rgba(0,212,255,0.08); border-left:4px solid #00D4FF; padding:1.25rem; border-radius:8px; margin:1.5rem 0;"><h5 style="color:#FFF; margin-bottom:0.4rem;"><i class="fa-solid fa-link"></i> Linked Service</h5><p style="color:var(--text-muted); margin:0;">${blog.related_service}</p></div>` : '',
      CTA_TEXT: blog.cta_text || 'Schedule a Technical Discovery Call',
      CTA_LINK: blog.cta_link || '/#contact'
    });

    res.send(html);
  } catch (err) {
    console.error(err);
    res.status(500).send('Error rendering service blog post.');
  }
});

// 3. News Article Template Route (/news/:slug)
app.get('/news/:slug', async (req, res) => {
  try {
    const news = await db.get(`SELECT * FROM news WHERE slug = ? AND status = 'Published' AND is_active = 1`, [req.params.slug]);
    if (!news) {
      return res.status(404).sendFile(path.join(__dirname, 'index.html'));
    }

    // Fetch related news articles
    const related = await db.query(`SELECT title, slug, featured_image, category, published_at FROM news WHERE id != ? AND status = 'Published' ORDER BY id DESC LIMIT 3`, [news.id]);
    let relatedHtml = '';
    related.forEach(r => {
      relatedHtml += `
        <div style="background:#0F102B; border:1px solid rgba(255,255,255,0.08); border-radius:12px; padding:1.25rem;">
          <span style="font-size:0.75rem; background:rgba(255,75,141,0.15); color:#FF4B8D; padding:0.2rem 0.6rem; border-radius:4px; text-transform:uppercase; font-weight:600;">${r.category}</span>
          <h4 style="font-size:1.1rem; color:#FFF; margin:0.75rem 0 0.5rem 0;"><a href="/news/${r.slug}" style="color:#FFF; text-decoration:none;">${r.title}</a></h4>
          <span style="color:var(--text-muted); font-size:0.85rem;">${(r.published_at || '').split('T')[0]}</span>
        </div>
      `;
    });

    const ogImg = news.og_image || news.featured_image || '/assets/wee_infotech_logo.png';
    const html = renderTemplate('news-template.html', {
      TITLE: news.title,
      META_TITLE: news.meta_title || news.title,
      META_DESC: news.meta_description || news.summary || '',
      META_KEYWORDS: news.meta_keywords || '',
      CANONICAL: `https://weeinfo.in/news/${news.slug}`,
      OG_IMAGE: ogImg,
      OG_IMAGE_ALT: news.og_image_alt || news.title,
      AUTHOR: news.author || 'Wee Info Tech Newsroom',
      DATE: (news.published_at || '').split('T')[0] || (news.created_at || '').split('T')[0],
      CATEGORY: news.category || 'Company News',
      BREADCRUMB: news.breadcrumb || `Home / News / ${news.title}`,
      SUMMARY: news.summary || '',
      FEATURED_IMAGE: news.featured_image || '/assets/wee_infotech_logo.png',
      CONTENT: news.content || '',
      SOURCE_URL: news.source_url ? `<div style="margin-top:2rem; padding:1rem; background:rgba(255,255,255,0.03); border-radius:8px;"><i class="fa-solid fa-arrow-up-right-from-square"></i> <strong>Original Source / Reference:</strong> <a href="${news.source_url}" target="_blank" rel="noopener" style="color:#00D4FF;">${news.source_url}</a></div>` : '',
      RELATED_NEWS: relatedHtml || '<p style="color:var(--text-muted);">No related news available.</p>'
    });

    res.send(html);
  } catch (err) {
    console.error(err);
    res.status(500).send('Error rendering news article.');
  }
});

// Listing routes for /blog, /service-blog, /news
app.get('/blog', async (req, res) => {
  try {
    const items = await db.query(`SELECT title, slug, summary, description, featured_image, category, author, read_time, published_at FROM blogs WHERE status = 'Published' AND is_active = 1 ORDER BY id DESC`);
    let cards = '';
    items.forEach(b => {
      cards += `
        <div class="product-card" style="display:flex; flex-direction:column;">
          <img src="${b.featured_image || '/assets/wee_infotech_logo.png'}" alt="${b.title}" style="width:100%; height:200px; object-fit:cover; border-radius:12px 12px 0 0;">
          <div style="padding:1.5rem; flex:1; display:flex; flex-direction:column;">
            <span style="font-size:0.75rem; background:rgba(0,212,255,0.15); color:#00D4FF; padding:0.25rem 0.6rem; border-radius:4px; text-transform:uppercase; font-weight:600; width:fit-content; margin-bottom:0.75rem;">${b.category}</span>
            <h3 style="font-size:1.25rem; color:#FFF; margin-bottom:0.5rem;"><a href="/blog/${b.slug}" style="color:#FFF; text-decoration:none;">${b.title}</a></h3>
            <p style="color:var(--text-muted); font-size:0.9rem; margin-bottom:1.25rem; flex:1;">${b.description || ''}</p>
            <div style="display:flex; justify-content:space-between; color:var(--text-muted); font-size:0.85rem; border-top:1px solid rgba(255,255,255,0.08); padding-top:0.75rem;">
              <span><i class="fa-regular fa-user"></i> ${b.author}</span>
              <span><i class="fa-regular fa-clock"></i> ${b.read_time}</span>
            </div>
          </div>
        </div>
      `;
    });
    const html = renderTemplate('blog-list-template.html', {
      TYPE_TITLE: 'General Blogs & Tech Insights',
      TYPE_DESC: 'Explore technical write-ups, architecture breakdowns, and mobile development tutorials by Wee Info Tech.',
      CARDS: cards || '<p style="color:var(--text-muted); grid-column:1/-1;">No blog posts published yet.</p>'
    });
    res.send(html);
  } catch (err) {
    res.status(500).send('Error loading blog list');
  }
});

app.get('/service-blog', async (req, res) => {
  try {
    const items = await db.query(`SELECT title, slug, intro, featured_image, service_category, author, duration FROM service_blogs WHERE status = 'Published' AND is_active = 1 ORDER BY id DESC`);
    let cards = '';
    items.forEach(b => {
      cards += `
        <div class="product-card" style="display:flex; flex-direction:column;">
          <img src="${b.featured_image || '/assets/wee_infotech_logo.png'}" alt="${b.title}" style="width:100%; height:200px; object-fit:cover; border-radius:12px 12px 0 0;">
          <div style="padding:1.5rem; flex:1; display:flex; flex-direction:column;">
            <span style="font-size:0.75rem; background:rgba(157,78,221,0.15); color:#9D4EDD; padding:0.25rem 0.6rem; border-radius:4px; text-transform:uppercase; font-weight:600; width:fit-content; margin-bottom:0.75rem;">${b.service_category}</span>
            <h3 style="font-size:1.25rem; color:#FFF; margin-bottom:0.5rem;"><a href="/service-blog/${b.slug}" style="color:#FFF; text-decoration:none;">${b.title}</a></h3>
            <p style="color:var(--text-muted); font-size:0.9rem; margin-bottom:1.25rem; flex:1;">${b.intro || ''}</p>
            <div style="display:flex; justify-content:space-between; color:var(--text-muted); font-size:0.85rem; border-top:1px solid rgba(255,255,255,0.08); padding-top:0.75rem;">
              <span><i class="fa-regular fa-user"></i> ${b.author}</span>
              <span><i class="fa-regular fa-clock"></i> ${b.duration}</span>
            </div>
          </div>
        </div>
      `;
    });
    const html = renderTemplate('blog-list-template.html', {
      TYPE_TITLE: 'Service Guides & Solution Articles',
      TYPE_DESC: 'In-depth service overviews, enterprise platform features, and implementation blueprints.',
      CARDS: cards || '<p style="color:var(--text-muted); grid-column:1/-1;">No service blogs published yet.</p>'
    });
    res.send(html);
  } catch (err) {
    res.status(500).send('Error loading service blog list');
  }
});

app.get('/news', async (req, res) => {
  try {
    const items = await db.query(`SELECT title, slug, summary, featured_image, category, author, published_at FROM news WHERE status = 'Published' AND is_active = 1 ORDER BY id DESC`);
    let cards = '';
    items.forEach(n => {
      cards += `
        <div class="product-card" style="display:flex; flex-direction:column;">
          <img src="${n.featured_image || '/assets/wee_infotech_logo.png'}" alt="${n.title}" style="width:100%; height:200px; object-fit:cover; border-radius:12px 12px 0 0;">
          <div style="padding:1.5rem; flex:1; display:flex; flex-direction:column;">
            <span style="font-size:0.75rem; background:rgba(255,75,141,0.15); color:#FF4B8D; padding:0.25rem 0.6rem; border-radius:4px; text-transform:uppercase; font-weight:600; width:fit-content; margin-bottom:0.75rem;">${n.category}</span>
            <h3 style="font-size:1.25rem; color:#FFF; margin-bottom:0.5rem;"><a href="/news/${n.slug}" style="color:#FFF; text-decoration:none;">${n.title}</a></h3>
            <p style="color:var(--text-muted); font-size:0.9rem; margin-bottom:1.25rem; flex:1;">${n.summary || ''}</p>
            <div style="display:flex; justify-content:space-between; color:var(--text-muted); font-size:0.85rem; border-top:1px solid rgba(255,255,255,0.08); padding-top:0.75rem;">
              <span><i class="fa-regular fa-user"></i> ${n.author}</span>
              <span><i class="fa-regular fa-calendar"></i> ${(n.published_at || '').split('T')[0]}</span>
            </div>
          </div>
        </div>
      `;
    });
    const html = renderTemplate('blog-list-template.html', {
      TYPE_TITLE: 'Wee Info Tech Newsroom & Announcements',
      TYPE_DESC: 'Company news, platform launches, milestone announcements, and industry updates.',
      CARDS: cards || '<p style="color:var(--text-muted); grid-column:1/-1;">No news articles published yet.</p>'
    });
    res.send(html);
  } catch (err) {
    res.status(500).send('Error loading news list');
  }
});

// Product & Portfolio Landing Page Routes
app.get('/portfolio', (req, res) => {
  res.sendFile(path.join(__dirname, 'portfolio.html'));
});
app.get('/turfmate', (req, res) => {
  res.sendFile(path.join(__dirname, 'turfmate.html'));
});
app.get(['/ominigo', '/omnaigo'], (req, res) => {
  res.sendFile(path.join(__dirname, 'ominigo.html'));
});
app.get(['/modern-flowers', '/modernflowers'], (req, res) => {
  res.sendFile(path.join(__dirname, 'modern-flowers.html'));
});
app.get(['/motobazaar', '/sasi-bikes'], (req, res) => {
  res.sendFile(path.join(__dirname, 'motobazaar.html'));
});
app.get(['/tn-now', '/tnnow', '/tn24'], (req, res) => {
  res.sendFile(path.join(__dirname, 'tn-now.html'));
});

// Admin Explicit Routes
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin', 'index.html'));
});
app.get('/admin/login', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin', 'login.html'));
});
app.use('/admin', express.static(path.join(__dirname, 'public', 'admin')));

// Explicit APK Download Route (sets Android package MIME type)
app.get(['/downloads/TN-NOW-Local-News.apk', '/downloads/tn-now.apk', '/assets/downloads/TN-NOW-Local-News.apk'], (req, res) => {
  const apkPath = path.join(__dirname, 'assets', 'downloads', 'TN-NOW-Local-News.apk');
  if (!fs.existsSync(apkPath)) {
    return res.status(404).send('APK file not found.');
  }
  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  res.download(apkPath, 'TN-NOW-Local-News.apk');
});

// Serve main website static files
app.use(express.static(__dirname));

// Fallback to index.html for SPA/root
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Start server immediately & initialize database asynchronously
app.listen(PORT, () => {
  console.log(`================================================`);
  console.log(`Wee Info Tech Enterprise Server running on port ${PORT}`);
  console.log(`Public Website : http://localhost:${PORT}`);
  console.log(`Admin Panel    : http://localhost:${PORT}/admin`);
  console.log(`================================================`);

  db.init()
    .then(() => {
      console.log('[DB] Ready for incoming connections.');
    })
    .catch(err => {
      console.error('[DB Error] Initialization failed:', err);
    });
});
