// Wee Info Tech - Admin Panel JS Controller

const token = localStorage.getItem('weeinfo_admin_token');
if (!token && !window.location.pathname.endsWith('login.html')) {
  window.location.href = '/admin/login.html';
}

const userObj = JSON.parse(localStorage.getItem('weeinfo_admin_user') || '{}');
if (userObj.name) {
  const adminNameEl = document.getElementById('adminName');
  if (adminNameEl) adminNameEl.textContent = userObj.name;
}

// Global Quill Editor Instances
let quillBlog = null;
let quillServiceBlog = null;
let quillNews = null;

document.addEventListener('DOMContentLoaded', () => {
  // 1. Initialize Quill Rich Text Editors
  if (document.getElementById('blogEditor')) {
    quillBlog = new Quill('#blogEditor', {
      theme: 'snow',
      modules: { toolbar: [['bold', 'italic', 'underline'], [{ 'header': [1, 2, 3, false] }], [{ 'list': 'ordered' }, { 'list': 'bullet' }], ['link', 'clean']] }
    });
  }

  if (document.getElementById('sbEditor')) {
    quillServiceBlog = new Quill('#sbEditor', {
      theme: 'snow',
      modules: { toolbar: [['bold', 'italic', 'underline'], [{ 'header': [1, 2, 3, false] }], [{ 'list': 'ordered' }, { 'list': 'bullet' }], ['link', 'clean']] }
    });
  }

  if (document.getElementById('newsEditor')) {
    quillNews = new Quill('#newsEditor', {
      theme: 'snow',
      modules: { toolbar: [['bold', 'italic', 'underline'], [{ 'header': [1, 2, 3, false] }], [{ 'list': 'ordered' }, { 'list': 'bullet' }], ['link', 'clean']] }
    });
  }

  // 2. Tab Switcher
  const navLinks = document.querySelectorAll('.nav-link');
  navLinks.forEach(link => {
    link.addEventListener('click', () => {
      const targetTab = link.getAttribute('data-tab');
      switchToTab(targetTab);
    });
  });

  // 3. Logout Event
  const logoutBtn = document.getElementById('logoutBtn');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', () => {
      localStorage.removeItem('weeinfo_admin_token');
      localStorage.removeItem('weeinfo_admin_user');
      window.location.href = '/admin/login.html';
    });
  }

  // 4. Attach Form Handlers
  setupFormListeners();

  // Initial Data Load
  loadDashboardStats();
});

function switchToTab(tabId) {
  document.querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));
  document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));

  const activeLink = document.querySelector(`.nav-link[data-tab="${tabId}"]`);
  const activeContent = document.getElementById(tabId);
  if (activeLink) activeLink.classList.add('active');
  if (activeContent) activeContent.classList.add('active');

  const titleMap = {
    'tab-dashboard': 'Dashboard Overview',
    'tab-seo': 'SEO & Open Graph Metadata Management',
    'tab-leads': 'Lead Management & Enquiries',
    'tab-blogs': 'General Blog Management',
    'tab-service-blogs': 'Service Blog Management',
    'tab-news': 'Company News & Announcements',
    'tab-faqs': 'FAQ Management'
  };
  const titleEl = document.getElementById('currentTabTitle');
  if (titleEl) titleEl.textContent = titleMap[tabId] || 'Admin Control Panel';

  // Load Tab Specific Data
  if (tabId === 'tab-dashboard') loadDashboardStats();
  if (tabId === 'tab-seo') loadSeoPages();
  if (tabId === 'tab-leads') loadLeads();
  if (tabId === 'tab-blogs') loadBlogs();
  if (tabId === 'tab-service-blogs') loadServiceBlogs();
  if (tabId === 'tab-news') loadNews();
  if (tabId === 'tab-faqs') loadFaqs();
}

function getApiUrl(endpoint) {
  let customBackend = localStorage.getItem('weeinfo_api_url') || '';
  if (customBackend.includes('weeinfo.onrender.com')) {
    customBackend = 'https://website-dup1.onrender.com';
    localStorage.setItem('weeinfo_api_url', customBackend);
  }
  if (!customBackend && (window.location.hostname.includes('weeinfo.in') || window.location.hostname.includes('github.io'))) {
    customBackend = 'https://website-dup1.onrender.com';
  }
  if (customBackend && endpoint.startsWith('/api/')) {
    return customBackend.replace(/\/$/, '') + endpoint;
  }
  return endpoint;
}

// API Fetch Helper with Auth Header
async function fetchAuth(url, options = {}) {
  options.headers = options.headers || {};
  options.headers['Authorization'] = `Bearer ${token}`;
  const fullUrl = getApiUrl(url);
  const res = await fetch(fullUrl, options);
  if (res.status === 401 || res.status === 403) {
    localStorage.removeItem('weeinfo_admin_token');
    window.location.href = '/admin/login.html';
  }
  return res.json();
}

// Upload Image Helper
async function uploadFile(fileInputEl) {
  if (!fileInputEl || !fileInputEl.files || !fileInputEl.files[0]) return null;
  const formData = new FormData();
  formData.append('image', fileInputEl.files[0]);

  const targetUrl = getApiUrl('/api/upload');
  const res = await fetch(targetUrl, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}` },
    body: formData
  });
  const data = await res.json();
  if (data.success) return data.url;
  throw new Error(data.error || 'Upload failed');
}

// Modal Utilities
function closeModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) modal.style.display = 'none';
}

function openModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) modal.style.display = 'flex';
}

// =========================================================================
// 1. DASHBOARD LOAD
// =========================================================================
async function loadDashboardStats() {
  try {
    const res = await fetchAuth('/api/dashboard/stats');
    if (res.success) {
      document.getElementById('statTotalLeads').textContent = res.stats.totalLeads;
      document.getElementById('statTodayLeads').textContent = res.stats.todayLeads;
      document.getElementById('statBlogs').textContent = res.stats.publishedGeneralBlogs;
      document.getElementById('statServiceBlogs').textContent = res.stats.publishedServiceBlogs;
      document.getElementById('statNews').textContent = res.stats.publishedNews;

      const tbody = document.getElementById('recentLeadsTableBody');
      if (res.recentLeads && res.recentLeads.length > 0) {
        tbody.innerHTML = res.recentLeads.map(l => `
          <tr>
            <td>${(l.created_at || '').split('T')[0]}</td>
            <td><strong>${l.name}</strong></td>
            <td>${l.email}<br><small style="color:var(--text-muted);">${l.phone}</small></td>
            <td>${l.service || 'General'}</td>
            <td><span class="badge badge-${(l.status || 'new').toLowerCase()}">${l.status}</span></td>
          </tr>
        `).join('');
      } else {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; color:var(--text-muted);">No recent enquiries.</td></tr>';
      }
    }
  } catch (err) {
    console.error('Failed to load stats:', err);
  }
}

// =========================================================================
// 2. SEO & OG MANAGER
// =========================================================================
async function loadSeoPages() {
  try {
    const res = await fetchAuth('/api/seo');
    if (res.success) {
      if (res.defaultOgImage) {
        document.getElementById('defaultOgPreviewImg').src = res.defaultOgImage;
      }
      if (res.defaultOgAlt) {
        document.getElementById('defaultOgAlt').value = res.defaultOgAlt;
      }

      const tbody = document.getElementById('seoPagesTableBody');
      tbody.innerHTML = res.data.map(p => `
        <tr>
          <td><strong>${p.page_name}</strong></td>
          <td><code>${p.page_url}</code></td>
          <td>${p.meta_title || '-'}</td>
          <td style="max-width:200px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${p.meta_description || '-'}</td>
          <td><small style="color:var(--text-muted);">${p.canonical_url || '-'}</small></td>
          <td><button class="btn-action" onclick="openSeoModal(${p.id})"><i class="fa-solid fa-pen"></i> Edit SEO</button></td>
        </tr>
      `).join('');
    }
  } catch (err) {
    console.error(err);
  }
}

async function openSeoModal(id) {
  const res = await fetchAuth('/api/seo');
  if (res.success) {
    const page = res.data.find(p => p.id === id);
    if (page) {
      document.getElementById('seoId').value = page.id;
      document.getElementById('seoModalTitle').textContent = `Edit SEO: ${page.page_name}`;
      document.getElementById('seoMetaTitle').value = page.meta_title || '';
      document.getElementById('seoMetaDesc').value = page.meta_description || '';
      document.getElementById('seoMetaKeywords').value = page.meta_keywords || '';
      document.getElementById('seoCanonical').value = page.canonical_url || '';
      document.getElementById('seoOgImage').value = page.og_image || '';
      document.getElementById('seoOgAlt').value = page.og_image_alt || '';
      document.getElementById('seoOgPreview').src = page.og_image || res.defaultOgImage || '/assets/wee_infotech_logo.png';
      openModal('seoModal');
    }
  }
}

// =========================================================================
// 3. LEADS MANAGEMENT
// =========================================================================
async function loadLeads() {
  try {
    const status = document.getElementById('leadStatusFilter').value;
    const search = document.getElementById('leadSearchInput').value.trim();
    let url = `/api/leads?status=${status}`;
    if (search) url += `&search=${encodeURIComponent(search)}`;

    const res = await fetchAuth(url);
    if (res.success) {
      const tbody = document.getElementById('leadsTableBody');
      if (res.data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; color:var(--text-muted);">No leads found matching criteria.</td></tr>';
        return;
      }
      tbody.innerHTML = res.data.map(l => `
        <tr>
          <td>${(l.created_at || '').split('T')[0]}</td>
          <td><strong>${l.name}</strong></td>
          <td>${l.email}<br><small style="color:var(--text-muted);">${l.phone}</small></td>
          <td>${l.service || 'General Inquiry'}</td>
          <td>
            <select class="form-select" style="padding:0.25rem 0.5rem; font-size:0.8rem; width:110px;" onchange="updateLeadStatus(${l.id}, this.value)">
              <option value="New" ${l.status === 'New' ? 'selected' : ''}>New</option>
              <option value="Contacted" ${l.status === 'Contacted' ? 'selected' : ''}>Contacted</option>
              <option value="Converted" ${l.status === 'Converted' ? 'selected' : ''}>Converted</option>
            </select>
          </td>
          <td>
            <button class="btn-action" onclick="alert('Message from ${l.name}:\\n\\n' + \`${(l.message || 'No message provided.').replace(/`/g, '')}\`)"><i class="fa-solid fa-eye"></i> View</button>
          </td>
        </tr>
      `).join('');
    }
  } catch (err) {
    console.error(err);
  }
}

async function updateLeadStatus(id, newStatus) {
  const res = await fetchAuth(`/api/leads/${id}/status`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: newStatus })
  });
  if (res.success) {
    loadDashboardStats();
  }
}

// =========================================================================
// 4. GENERAL BLOGS MANAGEMENT
// =========================================================================
async function loadBlogs() {
  try {
    const res = await fetchAuth('/api/blogs');
    if (res.success) {
      const tbody = document.getElementById('blogsTableBody');
      tbody.innerHTML = res.data.map(b => `
        <tr>
          <td><strong>${b.title}</strong><br><small style="color:var(--text-muted);">/blog/${b.slug}</small></td>
          <td><span class="badge" style="background:rgba(0,212,255,0.15); color:#00D4FF;">${b.category}</span></td>
          <td>${b.author}</td>
          <td>${b.read_time}</td>
          <td><span class="badge badge-${b.status === 'Published' ? 'published' : 'draft'}">${b.status}</span></td>
          <td>
            <button class="btn-action" onclick="editBlog(${b.id})"><i class="fa-solid fa-pen"></i></button>
            <button class="btn-action" style="color:#FF4B8D; border-color:#FF4B8D;" onclick="deleteBlog(${b.id})"><i class="fa-solid fa-trash"></i></button>
          </td>
        </tr>
      `).join('');
    }
  } catch (err) {
    console.error(err);
  }
}

function openBlogModal() {
  document.getElementById('blogId').value = '';
  document.getElementById('blogModalTitle').textContent = 'Create General Blog Post';
  document.getElementById('blogForm').reset();
  if (quillBlog) quillBlog.root.innerHTML = '';
  openModal('blogModal');
}

async function editBlog(id) {
  const res = await fetchAuth(`/api/blogs/${id}`);
  if (res.success) {
    const b = res.data;
    document.getElementById('blogId').value = b.id;
    document.getElementById('blogModalTitle').textContent = 'Edit Blog Post';
    document.getElementById('blogTitle').value = b.title;
    document.getElementById('blogSlug').value = b.slug;
    document.getElementById('blogCategory').value = b.category;
    document.getElementById('blogAuthor').value = b.author;
    document.getElementById('blogDesc').value = b.description || '';
    document.getElementById('blogStatus').value = b.status;
    document.getElementById('blogOgAlt').value = b.og_image_alt || '';
    document.getElementById('blogFeaturedImage').value = b.featured_image || '';
    document.getElementById('blogOgImage').value = b.og_image || '';
    document.getElementById('blogMetaTitle').value = b.meta_title || '';
    document.getElementById('blogMetaDesc').value = b.meta_description || '';
    document.getElementById('blogMetaKeywords').value = b.meta_keywords || '';
    document.getElementById('blogBreadcrumb').value = b.breadcrumb || '';
    if (quillBlog) quillBlog.root.innerHTML = b.content || '';
    openModal('blogModal');
  }
}

async function deleteBlog(id) {
  if (confirm('Are you sure you want to delete this blog post?')) {
    await fetchAuth(`/api/blogs/${id}`, { method: 'DELETE' });
    loadBlogs();
  }
}

// =========================================================================
// 5. SERVICE BLOGS MANAGEMENT
// =========================================================================
async function loadServiceBlogs() {
  try {
    const res = await fetchAuth('/api/service-blogs');
    if (res.success) {
      const tbody = document.getElementById('serviceBlogsTableBody');
      tbody.innerHTML = res.data.map(b => `
        <tr>
          <td><strong>${b.title}</strong><br><small style="color:var(--text-muted);">/service-blog/${b.slug}</small></td>
          <td><span class="badge" style="background:rgba(157,78,221,0.15); color:#9D4EDD;">${b.service_category}</span></td>
          <td>${b.duration}</td>
          <td><span class="badge badge-${b.status === 'Published' ? 'published' : 'draft'}">${b.status}</span></td>
          <td>
            <button class="btn-action" onclick="editServiceBlog(${b.id})"><i class="fa-solid fa-pen"></i></button>
            <button class="btn-action" style="color:#FF4B8D; border-color:#FF4B8D;" onclick="deleteServiceBlog(${b.id})"><i class="fa-solid fa-trash"></i></button>
          </td>
        </tr>
      `).join('');
    }
  } catch (err) {
    console.error(err);
  }
}

function openServiceBlogModal() {
  document.getElementById('sbId').value = '';
  document.getElementById('serviceBlogModalTitle').textContent = 'Create Service Blog';
  document.getElementById('serviceBlogForm').reset();
  if (quillServiceBlog) quillServiceBlog.root.innerHTML = '';
  openModal('serviceBlogModal');
}

async function editServiceBlog(id) {
  const res = await fetchAuth('/api/service-blogs');
  if (res.success) {
    const b = res.data.find(x => x.id === id);
    if (b) {
      document.getElementById('sbId').value = b.id;
      document.getElementById('serviceBlogModalTitle').textContent = 'Edit Service Blog';
      document.getElementById('sbTitle').value = b.title;
      document.getElementById('sbSlug').value = b.slug;
      document.getElementById('sbCategory').value = b.service_category;
      document.getElementById('sbDuration').value = b.duration;
      document.getElementById('sbIntro').value = b.intro || '';
      document.getElementById('sbRelatedService').value = b.related_service || '';
      document.getElementById('sbCtaText').value = b.cta_text || '';
      document.getElementById('sbStatus').value = b.status;
      document.getElementById('sbFeaturedImage').value = b.featured_image || '';
      document.getElementById('sbMetaTitle').value = b.meta_title || '';
      document.getElementById('sbMetaDesc').value = b.meta_description || '';
      document.getElementById('sbMetaKeywords').value = b.meta_keywords || '';
      document.getElementById('sbBreadcrumb').value = b.breadcrumb || '';
      if (quillServiceBlog) quillServiceBlog.root.innerHTML = b.content || '';
      openModal('serviceBlogModal');
    }
  }
}

async function deleteServiceBlog(id) {
  if (confirm('Are you sure you want to delete this service blog?')) {
    await fetchAuth(`/api/service-blogs/${id}`, { method: 'DELETE' });
    loadServiceBlogs();
  }
}

// =========================================================================
// 6. NEWS MANAGEMENT
// =========================================================================
async function loadNews() {
  try {
    const res = await fetchAuth('/api/news');
    if (res.success) {
      const tbody = document.getElementById('newsTableBody');
      tbody.innerHTML = res.data.map(n => `
        <tr>
          <td><strong>${n.title}</strong><br><small style="color:var(--text-muted);">/news/${n.slug}</small></td>
          <td><span class="badge" style="background:rgba(255,75,141,0.15); color:#FF4B8D;">${n.category}</span></td>
          <td>${(n.published_at || '').split('T')[0]}</td>
          <td><span class="badge badge-${n.status === 'Published' ? 'published' : 'draft'}">${n.status}</span></td>
          <td>
            <button class="btn-action" onclick="editNews(${n.id})"><i class="fa-solid fa-pen"></i></button>
            <button class="btn-action" style="color:#FF4B8D; border-color:#FF4B8D;" onclick="deleteNews(${n.id})"><i class="fa-solid fa-trash"></i></button>
          </td>
        </tr>
      `).join('');
    }
  } catch (err) {
    console.error(err);
  }
}

function openNewsModal() {
  document.getElementById('newsId').value = '';
  document.getElementById('newsModalTitle').textContent = 'Create News Article';
  document.getElementById('newsForm').reset();
  if (quillNews) quillNews.root.innerHTML = '';
  openModal('newsModal');
}

async function editNews(id) {
  const res = await fetchAuth('/api/news');
  if (res.success) {
    const n = res.data.find(x => x.id === id);
    if (n) {
      document.getElementById('newsId').value = n.id;
      document.getElementById('newsModalTitle').textContent = 'Edit News Article';
      document.getElementById('newsTitle').value = n.title;
      document.getElementById('newsCategory').value = n.category;
      document.getElementById('newsSummary').value = n.summary || '';
      document.getElementById('newsSourceUrl').value = n.source_url || '';
      document.getElementById('newsStatus').value = n.status;
      document.getElementById('newsFeaturedImage').value = n.featured_image || '';
      if (quillNews) quillNews.root.innerHTML = n.content || '';
      openModal('newsModal');
    }
  }
}

async function deleteNews(id) {
  if (confirm('Are you sure you want to delete this news article?')) {
    await fetchAuth(`/api/news/${id}`, { method: 'DELETE' });
    loadNews();
  }
}

// =========================================================================
// 7. FAQS MANAGEMENT
// =========================================================================
async function loadFaqs() {
  try {
    const res = await fetchAuth('/api/faqs');
    if (res.success) {
      const tbody = document.getElementById('faqsTableBody');
      tbody.innerHTML = res.data.map(f => `
        <tr>
          <td>${f.display_order}</td>
          <td><strong>${f.question}</strong></td>
          <td>${f.service}</td>
          <td><span class="badge badge-${f.is_active ? 'published' : 'draft'}">${f.is_active ? 'Active' : 'Inactive'}</span></td>
          <td>
            <button class="btn-action" onclick="editFaq(${f.id})"><i class="fa-solid fa-pen"></i></button>
            <button class="btn-action" style="color:#FF4B8D; border-color:#FF4B8D;" onclick="deleteFaq(${f.id})"><i class="fa-solid fa-trash"></i></button>
          </td>
        </tr>
      `).join('');
    }
  } catch (err) {
    console.error(err);
  }
}

function openFaqModal() {
  document.getElementById('faqId').value = '';
  document.getElementById('faqModalTitle').textContent = 'Add New FAQ';
  document.getElementById('faqForm').reset();
  openModal('faqModal');
}

async function editFaq(id) {
  const res = await fetchAuth('/api/faqs');
  if (res.success) {
    const f = res.data.find(x => x.id === id);
    if (f) {
      document.getElementById('faqId').value = f.id;
      document.getElementById('faqModalTitle').textContent = 'Edit FAQ';
      document.getElementById('faqQuestion').value = f.question;
      document.getElementById('faqAnswer').value = f.answer;
      document.getElementById('faqService').value = f.service;
      document.getElementById('faqOrder').value = f.display_order;
      openModal('faqModal');
    }
  }
}

async function deleteFaq(id) {
  if (confirm('Are you sure you want to delete this FAQ?')) {
    await fetchAuth(`/api/faqs/${id}`, { method: 'DELETE' });
    loadFaqs();
  }
}

// =========================================================================
// ATTACH FORM SUBMISSION LISTENERS
// =========================================================================
function setupFormListeners() {
  // Save Default OG Image
  const saveDefaultOgBtn = document.getElementById('saveDefaultOgBtn');
  if (saveDefaultOgBtn) {
    saveDefaultOgBtn.addEventListener('click', async () => {
      try {
        const fileInput = document.getElementById('defaultOgFile');
        const altInput = document.getElementById('defaultOgAlt');
        let imgUrl = document.getElementById('defaultOgPreviewImg').src;

        if (fileInput.files.length > 0) {
          imgUrl = await uploadFile(fileInput);
        }

        const res = await fetchAuth('/api/seo/default-og', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ og_image: imgUrl, og_image_alt: altInput.value })
        });
        if (res.success) {
          alert('Default Open Graph image updated!');
          document.getElementById('defaultOgPreviewImg').src = imgUrl;
        }
      } catch (err) {
        alert(err.message);
      }
    });
  }

  // SEO Form Submit
  const seoForm = document.getElementById('seoForm');
  if (seoForm) {
    seoForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('seoId').value;
      const fileInput = document.getElementById('seoOgFile');
      let ogImg = document.getElementById('seoOgImage').value;

      if (fileInput && fileInput.files.length > 0) {
        ogImg = await uploadFile(fileInput);
      }

      const body = {
        meta_title: document.getElementById('seoMetaTitle').value,
        meta_description: document.getElementById('seoMetaDesc').value,
        meta_keywords: document.getElementById('seoMetaKeywords').value,
        canonical_url: document.getElementById('seoCanonical').value,
        og_image: ogImg,
        og_image_alt: document.getElementById('seoOgAlt').value
      };

      const res = await fetchAuth(`/api/seo/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (res.success) {
        closeModal('seoModal');
        loadSeoPages();
      }
    });
  }

  // General Blog Form Submit
  const blogForm = document.getElementById('blogForm');
  if (blogForm) {
    blogForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('blogId').value;
      const featFile = document.getElementById('blogFeaturedFile');
      const ogFile = document.getElementById('blogOgFile');

      let featUrl = document.getElementById('blogFeaturedImage').value;
      let ogUrl = document.getElementById('blogOgImage').value;

      if (featFile && featFile.files.length > 0) featUrl = await uploadFile(featFile);
      if (ogFile && ogFile.files.length > 0) ogUrl = await uploadFile(ogFile);

      const body = {
        title: document.getElementById('blogTitle').value,
        slug: document.getElementById('blogSlug').value,
        meta_title: document.getElementById('blogMetaTitle').value,
        meta_description: document.getElementById('blogMetaDesc').value,
        meta_keywords: document.getElementById('blogMetaKeywords').value,
        breadcrumb: document.getElementById('blogBreadcrumb').value,
        category: document.getElementById('blogCategory').value,
        author: document.getElementById('blogAuthor').value,
        description: document.getElementById('blogDesc').value,
        content: quillBlog ? quillBlog.root.innerHTML : '',
        featured_image: featUrl,
        og_image: ogUrl || featUrl,
        og_image_alt: document.getElementById('blogOgAlt').value,
        status: document.getElementById('blogStatus').value
      };

      const url = id ? `/api/blogs/${id}` : '/api/blogs';
      const method = id ? 'PUT' : 'POST';

      const res = await fetchAuth(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (res.success) {
        closeModal('blogModal');
        loadBlogs();
        loadDashboardStats();
      }
    });
  }

  // Service Blog Form Submit
  const serviceBlogForm = document.getElementById('serviceBlogForm');
  if (serviceBlogForm) {
    serviceBlogForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('sbId').value;
      const featFile = document.getElementById('sbFeaturedFile');
      let featUrl = document.getElementById('sbFeaturedImage').value;

      if (featFile && featFile.files.length > 0) featUrl = await uploadFile(featFile);

      const body = {
        title: document.getElementById('sbTitle').value,
        slug: document.getElementById('sbSlug').value,
        meta_title: document.getElementById('sbMetaTitle').value,
        meta_description: document.getElementById('sbMetaDesc').value,
        meta_keywords: document.getElementById('sbMetaKeywords').value,
        breadcrumb: document.getElementById('sbBreadcrumb').value,
        service_category: document.getElementById('sbCategory').value,
        duration: document.getElementById('sbDuration').value,
        intro: document.getElementById('sbIntro').value,
        content: quillServiceBlog ? quillServiceBlog.root.innerHTML : '',
        related_service: document.getElementById('sbRelatedService').value,
        cta_text: document.getElementById('sbCtaText').value,
        featured_image: featUrl,
        status: document.getElementById('sbStatus').value
      };

      const url = id ? `/api/service-blogs/${id}` : '/api/service-blogs';
      const method = id ? 'PUT' : 'POST';

      const res = await fetchAuth(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (res.success) {
        closeModal('serviceBlogModal');
        loadServiceBlogs();
        loadDashboardStats();
      }
    });
  }

  // News Form Submit
  const newsForm = document.getElementById('newsForm');
  if (newsForm) {
    newsForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('newsId').value;
      const featFile = document.getElementById('newsFeaturedFile');
      let featUrl = document.getElementById('newsFeaturedImage').value;

      if (featFile && featFile.files.length > 0) featUrl = await uploadFile(featFile);

      const body = {
        title: document.getElementById('newsTitle').value,
        category: document.getElementById('newsCategory').value,
        summary: document.getElementById('newsSummary').value,
        content: quillNews ? quillNews.root.innerHTML : '',
        source_url: document.getElementById('newsSourceUrl').value,
        featured_image: featUrl,
        status: document.getElementById('newsStatus').value
      };

      const url = id ? `/api/news/${id}` : '/api/news';
      const method = id ? 'PUT' : 'POST';

      const res = await fetchAuth(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (res.success) {
        closeModal('newsModal');
        loadNews();
        loadDashboardStats();
      }
    });
  }

  // FAQ Form Submit
  const faqForm = document.getElementById('faqForm');
  if (faqForm) {
    faqForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('faqId').value;
      const body = {
        question: document.getElementById('faqQuestion').value,
        answer: document.getElementById('faqAnswer').value,
        service: document.getElementById('faqService').value,
        display_order: parseInt(document.getElementById('faqOrder').value || 0)
      };

      const url = id ? `/api/faqs/${id}` : '/api/faqs';
      const method = id ? 'PUT' : 'POST';

      const res = await fetchAuth(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (res.success) {
        closeModal('faqModal');
        loadFaqs();
      }
    });
  }

  // Lead Filters & Export Listeners
  const leadStatusFilter = document.getElementById('leadStatusFilter');
  if (leadStatusFilter) leadStatusFilter.addEventListener('change', loadLeads);

  const leadSearchInput = document.getElementById('leadSearchInput');
  if (leadSearchInput) {
    let timeout = null;
    leadSearchInput.addEventListener('input', () => {
      clearTimeout(timeout);
      timeout = setTimeout(loadLeads, 300);
    });
  }

  const exportLeadsCsvBtn = document.getElementById('exportLeadsCsvBtn');
  if (exportLeadsCsvBtn) {
    exportLeadsCsvBtn.addEventListener('click', () => {
      window.open('/api/leads/export/csv?token=' + token, '_blank');
    });
  }
}
