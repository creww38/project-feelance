const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');

// ============================================
// KONFIGURASI (semua secret WAJIB dari environment variable, jangan hardcode)
//   SUPABASE_URL, SUPABASE_SECRET_KEY, JWT_ACCESS_SECRET
//   CORS_ORIGIN (opsional, pisahkan koma; kosong = cross-origin ditolak,
//                dashboard satu origin tetap jalan tanpa CORS)
//   PORT (opsional, default 5000, hanya untuk jalan lokal)
// ============================================
const JWT_SECRET = (process.env.JWT_ACCESS_SECRET || '').length >= 32 ? process.env.JWT_ACCESS_SECRET : '';
// Hash dummy untuk menyamakan waktu respons login (anti enumerasi email).
const DUMMY_HASH = '$2a$10$xHpQ7a65RgGZFDJtYNYaDeUH.zy3zl0lvxrq3qqwpL1dJORQp98aO';
const supabase = (process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY)
  ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY)
  : null;
if (!supabase || !JWT_SECRET) {
  console.error('[config] Environment belum lengkap: cek SUPABASE_URL, SUPABASE_SECRET_KEY, JWT_ACCESS_SECRET');
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // di belakang proxy Vercel: IP klien asli untuk rate-limit
const corsOrigins = (process.env.CORS_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
app.use(cors({ origin: corsOrigins.length ? corsOrigins : false, methods: ['GET', 'POST', 'PUT', 'DELETE'] }));
app.use(express.json({ limit: '256kb' }));
// Header keamanan di semua respons.
app.use((req, res, next) => {
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com https://unpkg.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net https://cdnjs.cloudflare.com",
    "font-src 'self' data: https://fonts.gstatic.com https://cdnjs.cloudflare.com",
    "img-src 'self' data: https:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join('; '));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (req.path.startsWith('/api')) res.setHeader('Cache-Control', 'no-store');
  next();
});
// Rate limiting: umum, login (anti brute-force), PPDB & pencarian (anti spam/enumerasi).
const limitUmum = rateLimit({ windowMs: 15 * 60 * 1000, max: 300, standardHeaders: true, legacyHeaders: false, message: { status: 'error', message: 'Terlalu banyak permintaan, coba lagi nanti' } });
const limitLogin = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false, message: { status: 'error', message: 'Terlalu banyak percobaan login, coba lagi nanti' } });
const limitKetat = rateLimit({ windowMs: 60 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, message: { status: 'error', message: 'Terlalu banyak permintaan, coba lagi nanti' } });
app.use('/api', limitUmum);

// Aset gambar disimpan sebagai .b64 (push GitHub via API teks) dan didekode saat disajikan.
app.get('/public/assets/:file', (req, res, next) => {
  const file = req.params.file;
  if (!/^[a-z0-9-]+\.(webp|png)$/.test(file)) return next();
  const b64Path = path.join(__dirname, 'public', 'assets', file + '.b64');
  fs.readFile(b64Path, 'utf8', (err, data) => {
    if (err) return next();
    res.setHeader('Content-Type', file.endsWith('.png') ? 'image/png' : 'image/webp');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(Buffer.from(data.trim(), 'base64'));
  });
});
// Serve static files from public folder
app.use('/public', express.static(path.join(__dirname, 'public'), { dotfiles: 'deny', index: false }));

// Semua route API butuh database; tanpa konfigurasi balas 503 yang jelas
// (bukan crash saat import / error mentah ke klien).
app.use('/api', (req, res, next) => {
  if (!supabase) return res.status(503).json({ status: 'error', message: 'Konfigurasi server belum lengkap' });
  next();
});

// Error internal dicatat di server saja, klien cukup dapat pesan umum.
const serverError = (res, err, status = 500) => {
  console.error(err);
  return res.status(status).json({ status: 'error', message: 'Terjadi kesalahan pada server' });
};
const pagination = (req) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 10));
  return { page, limit, from: (page - 1) * limit, to: page * limit - 1 };
};

// Validasi input: string wajib dengan batas panjang, ID aman.
const str = (v, max) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null);
const optStr = (v, max) => (v === undefined || v === null || v === '' ? null : str(v, max));
const idAman = (v) => typeof v === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(v);

// ============================================
// MIDDLEWARE AUTH
// ============================================
const authMiddleware = (req, res, next) => {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ status: 'error', message: 'Token required' });
  }
  try {
    const token = header.split(' ')[1];
    if (!JWT_SECRET) return res.status(503).json({ status: 'error', message: 'Konfigurasi server belum lengkap' });
    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
    req.userId = decoded.id;
    next();
  } catch {
    res.status(401).json({ status: 'error', message: 'Invalid token' });
  }
};

// ============================================
// DOCS
// ============================================
app.get('/docs', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'api-docs.html'));
});

app.get('/dashboard', (req, res) => {
  res.sendFile(path.join(__dirname, 'dashboard.html'));
});

// ============================================
// HEALTH
// ============================================
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ============================================
// ROOT
// ============================================
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'dashboard.html'));
});

app.get('/api-info', (req, res) => {
  res.json({ name: 'MAK-YATASHI', version: '1.0.0', docs: '/docs', dashboard: '/dashboard', health: '/health' });
});

// ============================================
// AUTH
// ============================================
app.post('/api/auth/login', limitLogin, async (req, res) => {
  try {
    if (!JWT_SECRET) return res.status(503).json({ status: 'error', message: 'Konfigurasi server belum lengkap' });
    const email = str((req.body || {}).email, 254);
    const password = (req.body || {}).password;
    if (!email || typeof password !== 'string' || !password || password.length > 128) return res.status(400).json({ status: 'error', message: 'Email and password required' });

    const { data: user, error } = await supabase.from('users').select('*').eq('email', email.toLowerCase()).single();
    if (error || !user) { await bcrypt.compare(password, DUMMY_HASH); return res.status(401).json({ status: 'error', message: 'Invalid credentials' }); }
    if (!user.is_active) return res.status(401).json({ status: 'error', message: 'Account disabled' });

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) return res.status(401).json({ status: 'error', message: 'Invalid credentials' });

    const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' });
    const { password: _, ...userData } = user;
    res.json({ status: 'success', message: 'Login berhasil', data: { user: userData, accessToken: token } });
  } catch (err) {
    serverError(res, err);
  }
});

app.get('/api/auth/me', authMiddleware, async (req, res) => {
  const { data: user, error } = await supabase.from('users').select('id, email, username, nama_lengkap, foto, no_telp, is_active, created_at').eq('id', req.userId).single();
  if (error || !user) return res.status(404).json({ status: 'error', message: 'User not found' });
  res.json({ status: 'success', data: { user } });
});

// ============================================
// BERITA
// ============================================
app.get('/api/berita', async (req, res) => {
  try {
    const { page, limit, from, to } = pagination(req);

    const { data, error, count } = await supabase
      .from('berita')
      .select('*', { count: 'exact' })
      .eq('status', 'PUBLISHED')
      .range(from, to)
      .order('published_at', { ascending: false });

    if (error) throw error;
    res.json({
      status: 'success',
      data: {
        items: data || [],
        meta: { total: count || 0, page, limit, totalPages: Math.ceil((count || 0) / limit) }
      }
    });
  } catch (err) {
    serverError(res, err);
  }
});

app.get('/api/berita/:slug', async (req, res) => {
  try {
    if (!/^[a-z0-9-]{1,200}$/.test(req.params.slug)) return res.status(404).json({ status: 'error', message: 'Berita tidak ditemukan' });
    const { data, error } = await supabase.from('berita').select('*').eq('slug', req.params.slug).eq('status', 'PUBLISHED').single();
    if (error || !data) return res.status(404).json({ status: 'error', message: 'Berita tidak ditemukan' });
    res.json({ status: 'success', data: { berita: data } });
  } catch (err) {
    serverError(res, err);
  }
});

app.post('/api/berita', authMiddleware, async (req, res) => {
  try {
    if (!str(req.body.judul, 200) || !str(req.body.konten, 50000)) return res.status(400).json({ status: 'error', message: 'Judul dan konten wajib diisi' });
    if (req.body.status && !['DRAFT', 'PUBLISHED'].includes(req.body.status)) return res.status(400).json({ status: 'error', message: 'Status tidak valid' });
    const { data, error } = await supabase.from('berita').insert({
      judul: req.body.judul,
      slug: req.body.judul.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
      konten: req.body.konten,
      ringkasan: req.body.ringkasan,
      gambar: req.body.gambar,
      status: req.body.status || 'DRAFT',
      author_id: req.userId,
      kategori_id: req.body.kategoriId,
      published_at: req.body.status === 'PUBLISHED' ? new Date().toISOString() : null,
    }).select().single();

    if (error) throw error;
    res.status(201).json({ status: 'success', message: 'Berita berhasil dibuat', data: { berita: data } });
  } catch (err) {
    serverError(res, err, 400);
  }
});

app.put('/api/berita/:id', authMiddleware, async (req, res) => {
  try {
    if (!idAman(req.params.id)) return res.status(400).json({ status: 'error', message: 'ID tidak valid' });
    if (req.body.status && !['DRAFT', 'PUBLISHED'].includes(req.body.status)) return res.status(400).json({ status: 'error', message: 'Status tidak valid' });
    const update = {};
    if (req.body.judul) update.judul = req.body.judul;
    if (req.body.konten) update.konten = req.body.konten;
    if (req.body.ringkasan !== undefined) update.ringkasan = req.body.ringkasan;
    if (req.body.gambar !== undefined) update.gambar = req.body.gambar;
    if (req.body.kategoriId !== undefined) update.kategori_id = req.body.kategoriId;
    if (req.body.status) {
      update.status = req.body.status;
      if (req.body.status === 'PUBLISHED') update.published_at = new Date().toISOString();
    }
    if (!Object.keys(update).length) return res.status(400).json({ status: 'error', message: 'Tidak ada data yang diubah' });

    const { data, error } = await supabase.from('berita').update(update).eq('id', req.params.id).select().single();
    if (error) throw error;
    res.json({ status: 'success', message: 'Berita berhasil diupdate', data: { berita: data } });
  } catch (err) {
    serverError(res, err, 400);
  }
});

app.delete('/api/berita/:id', authMiddleware, async (req, res) => {
  try {
    if (!idAman(req.params.id)) return res.status(400).json({ status: 'error', message: 'ID tidak valid' });
    const { error } = await supabase.from('berita').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ status: 'success', message: 'Berita berhasil dihapus' });
  } catch (err) {
    serverError(res, err, 400);
  }
});

// ============================================
// PENGUMUMAN
// ============================================
app.get('/api/pengumuman', async (req, res) => {
  try {
    const { data, error } = await supabase.from('pengumuman').select('*').eq('status', 'PUBLISHED').order('is_pinned', { ascending: false }).order('created_at', { ascending: false });
    if (error) throw error;
    res.json({ status: 'success', data: { items: data || [] } });
  } catch (err) {
    serverError(res, err);
  }
});

app.post('/api/pengumuman', authMiddleware, async (req, res) => {
  try {
    if (!str(req.body.judul, 200) || !str(req.body.konten, 50000)) return res.status(400).json({ status: 'error', message: 'Judul dan konten wajib diisi' });
    if (req.body.status && !['DRAFT', 'PUBLISHED'].includes(req.body.status)) return res.status(400).json({ status: 'error', message: 'Status tidak valid' });
    const { data, error } = await supabase.from('pengumuman').insert({
      judul: req.body.judul,
      konten: req.body.konten,
      is_pinned: req.body.isPinned || false,
      priority: req.body.priority || 0,
      status: req.body.status || 'PUBLISHED',
      author_id: req.userId,
      published_at: new Date().toISOString(),
    }).select().single();
    if (error) throw error;
    res.status(201).json({ status: 'success', message: 'Pengumuman berhasil dibuat', data: { pengumuman: data } });
  } catch (err) {
    serverError(res, err, 400);
  }
});

// ============================================
// AGENDA
// ============================================
app.get('/api/agenda', async (req, res) => {
  try {
    const { data, error } = await supabase.from('agenda').select('*').order('tanggal_mulai', { ascending: true });
    if (error) throw error;
    res.json({ status: 'success', data: { items: data || [] } });
  } catch (err) {
    serverError(res, err);
  }
});

app.post('/api/agenda', authMiddleware, async (req, res) => {
  try {
    if (!str(req.body.judul, 200) || !str(req.body.tanggalMulai, 40)) return res.status(400).json({ status: 'error', message: 'Judul dan tanggal mulai wajib diisi' });
    const { data, error } = await supabase.from('agenda').insert({
      judul: req.body.judul,
      deskripsi: req.body.deskripsi,
      lokasi: req.body.lokasi,
      tanggal_mulai: req.body.tanggalMulai,
      tanggal_selesai: req.body.tanggalSelesai,
      author_id: req.userId,
    }).select().single();
    if (error) throw error;
    res.status(201).json({ status: 'success', message: 'Agenda berhasil dibuat', data: { agenda: data } });
  } catch (err) {
    serverError(res, err, 400);
  }
});

// ============================================
// GALERI
// ============================================
app.get('/api/galeri', async (req, res) => {
  try {
    const { data, error } = await supabase.from('galeri').select('*').order('created_at', { ascending: false }).limit(20);
    if (error) throw error;
    res.json({ status: 'success', data: { items: data || [] } });
  } catch (err) {
    serverError(res, err);
  }
});

// ============================================
// PPDB
// ============================================
app.post('/api/ppdb', limitKetat, async (req, res) => {
  try {
    if (!str(req.body.namaLengkap, 100) || !/^\d{6,20}$/.test(String(req.body.nisn || ''))) return res.status(400).json({ status: 'error', message: 'Nama lengkap dan NISN wajib diisi' });
    const no = 'PPDB' + Date.now().toString().slice(-6) + crypto.randomInt(1000, 10000);
    const { data, error } = await supabase.from('ppdb').insert({
      no_pendaftaran: no,
      nama_lengkap: req.body.namaLengkap,
      nisn: req.body.nisn,
      jenis_kelamin: req.body.jenisKelamin,
      tempat_lahir: req.body.tempatLahir,
      tanggal_lahir: req.body.tanggalLahir,
      alamat: req.body.alamat,
      no_telp: req.body.noTelp,
      asal_sekolah: req.body.asalSekolah,
      nama_ortu: req.body.namaOrtu,
      no_telp_ortu: req.body.noTelpOrtu,
      jurusan_id: req.body.jurusanId,
      status: 'DRAFT',
    }).select().single();
    if (error) throw error;
    res.status(201).json({ status: 'success', message: 'Pendaftaran berhasil', data: { ppdb: data } });
  } catch (err) {
    serverError(res, err, 400);
  }
});

app.get('/api/ppdb/check/:no', limitKetat, async (req, res) => {
  try {
    const { data, error } = await supabase.from('ppdb').select('no_pendaftaran, status, jurusan_id, created_at').eq('no_pendaftaran', req.params.no).single();
    if (error || !data) return res.status(404).json({ status: 'error', message: 'Data tidak ditemukan' });
    res.json({ status: 'success', data: { ppdb: data } });
  } catch (err) {
    serverError(res, err);
  }
});

// ============================================
// DASHBOARD
// ============================================
app.get('/api/dashboard/admin', authMiddleware, async (req, res) => {
  try {
    const [users, berita, pengumuman, ppdb, guru, siswa] = await Promise.all([
      supabase.from('users').select('*', { count: 'exact', head: true }),
      supabase.from('berita').select('*', { count: 'exact', head: true }),
      supabase.from('pengumuman').select('*', { count: 'exact', head: true }),
      supabase.from('ppdb').select('*', { count: 'exact', head: true }),
      supabase.from('guru').select('*', { count: 'exact', head: true }),
      supabase.from('siswa').select('*', { count: 'exact', head: true }),
    ]);
    res.json({ status: 'success', data: {
      totalUsers: users.count || 0,
      totalBerita: berita.count || 0,
      totalPengumuman: pengumuman.count || 0,
      totalPPDB: ppdb.count || 0,
      totalGuru: guru.count || 0,
      totalSiswa: siswa.count || 0,
    }});
  } catch (err) {
    serverError(res, err);
  }
});

// ============================================
// USERS
// ============================================
app.get('/api/users', authMiddleware, async (req, res) => {
  try {
    const { page, limit, from, to } = pagination(req);
    const { data, error, count } = await supabase.from('users').select('id, email, username, nama_lengkap, foto, is_active, created_at', { count: 'exact' }).range(from, to).order('created_at', { ascending: false });
    if (error) throw error;
    res.json({ status: 'success', data: { items: data || [], meta: { total: count || 0, page, limit, totalPages: Math.ceil((count || 0) / limit) } } });
  } catch (err) {
    serverError(res, err);
  }
});

app.get('/api/users/profile', authMiddleware, async (req, res) => {
  try {
    const { data, error } = await supabase.from('users').select('id, email, username, nama_lengkap, foto, no_telp, alamat, is_active, created_at').eq('id', req.userId).single();
    if (error || !data) return res.status(404).json({ status: 'error', message: 'User not found' });
    res.json({ status: 'success', data: { user: data } });
  } catch (err) {
    serverError(res, err);
  }
});

app.get('/api/users/stats', authMiddleware, async (req, res) => {
  try {
    const [total, active, inactive] = await Promise.all([
      supabase.from('users').select('*', { count: 'exact', head: true }),
      supabase.from('users').select('*', { count: 'exact', head: true }).eq('is_active', true),
      supabase.from('users').select('*', { count: 'exact', head: true }).eq('is_active', false),
    ]);
    res.json({ status: 'success', data: { total: total.count || 0, active: active.count || 0, inactive: inactive.count || 0 } });
  } catch (err) {
    serverError(res, err);
  }
});

// ============================================
// GURU
// ============================================
app.get('/api/guru', authMiddleware, async (req, res) => {
  try {
    const { data, error } = await supabase.from('guru').select('*, users!inner(id, nama_lengkap, email, foto)');
    if (error) throw error;
    res.json({ status: 'success', data: { items: data || [] } });
  } catch (err) {
    serverError(res, err);
  }
});

// ============================================
// SISWA
// ============================================
app.get('/api/siswa', authMiddleware, async (req, res) => {
  try {
    const { data, error } = await supabase.from('siswa').select('*, users!inner(id, nama_lengkap, email, foto)');
    if (error) throw error;
    res.json({ status: 'success', data: { items: data || [] } });
  } catch (err) {
    serverError(res, err);
  }
});

// ============================================
// ABSENSI
// ============================================
app.post('/api/absensi', authMiddleware, async (req, res) => {
  try {
    if (!idAman(String(req.body.siswaId || '')) || !['HADIR', 'IZIN', 'SAKIT', 'ALPA', 'TERLAMBAT'].includes(req.body.status)) return res.status(400).json({ status: 'error', message: 'Siswa dan status wajib diisi' });
    const { data, error } = await supabase.from('absensi').insert({
      siswa_id: req.body.siswaId,
      status: req.body.status,
      keterangan: req.body.keterangan,
      tanggal: new Date().toISOString(),
    }).select().single();
    if (error) throw error;
    res.status(201).json({ status: 'success', message: 'Absensi tercatat', data: { absensi: data } });
  } catch (err) {
    serverError(res, err, 400);
  }
});

app.get('/api/absensi/siswa', authMiddleware, async (req, res) => {
  try {
    const siswaId = req.userId; // abaikan query siswaId: jangan bisa intip absensi orang lain
    const { data, error } = await supabase.from('absensi').select('*').eq('siswa_id', siswaId).order('tanggal', { ascending: false });
    if (error) throw error;
    res.json({ status: 'success', data: { items: data || [] } });
  } catch (err) {
    serverError(res, err);
  }
});

// ============================================
// NOTIFIKASI
// ============================================
app.get('/api/notifikasi', authMiddleware, async (req, res) => {
  try {
    const { data, error } = await supabase.from('notifikasi').select('*').eq('user_id', req.userId).order('created_at', { ascending: false }).limit(20);
    if (error) throw error;
    res.json({ status: 'success', data: { items: data || [] } });
  } catch (err) {
    serverError(res, err);
  }
});

// ============================================
// PESAN
// ============================================
app.get('/api/pesan/conversations', authMiddleware, async (req, res) => {
  try {
    if (!/^[A-Za-z0-9-]+$/.test(String(req.userId))) return res.status(401).json({ status: 'error', message: 'Invalid token' });
    const { data, error } = await supabase.from('pesan').select('*').or(`pengirim_id.eq.${req.userId},penerima_id.eq.${req.userId}`).order('created_at', { ascending: false });
    if (error) throw error;
    res.json({ status: 'success', data: { items: data || [] } });
  } catch (err) {
    serverError(res, err);
  }
});

app.post('/api/pesan', authMiddleware, async (req, res) => {
  try {
    if (!idAman(String(req.body.penerimaId || '')) || !str(req.body.konten, 2000)) return res.status(400).json({ status: 'error', message: 'Penerima dan isi pesan wajib diisi' });
    const { data, error } = await supabase.from('pesan').insert({
      pengirim_id: req.userId,
      penerima_id: req.body.penerimaId,
      konten: req.body.konten,
    }).select().single();
    if (error) throw error;
    res.status(201).json({ status: 'success', message: 'Pesan terkirim', data: { pesan: data } });
  } catch (err) {
    serverError(res, err, 400);
  }
});

// ============================================
// PERPUSTAKAAN
// ============================================
app.get('/api/perpustakaan', authMiddleware, async (req, res) => {
  try {
    const { data, error } = await supabase.from('buku').select('*').order('created_at', { ascending: false });
    if (error) throw error;
    res.json({ status: 'success', data: { items: data || [] } });
  } catch (err) {
    serverError(res, err);
  }
});

// ============================================
// SEARCH
// ============================================
app.get('/api/search', limitKetat, async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().slice(0, 100);
    if (q.length < 2) return res.status(400).json({ status: 'error', message: 'Query q required' });
    const pattern = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const [berita, users] = await Promise.all([
      supabase.from('berita').select('id, judul, slug, ringkasan').eq('status', 'PUBLISHED').ilike('judul', pattern).limit(5),
      supabase.from('users').select('id, nama_lengkap, foto').ilike('nama_lengkap', pattern).limit(5),
    ]);
    res.json({ status: 'success', data: { berita: berita.data || [], users: users.data || [] } });
  } catch (err) {
    serverError(res, err);
  }
});

// ============================================
// CATCH ALL
// ============================================
app.all('*', (req, res) => {
  res.status(404).json({ status: 'error', message: 'Route tidak ditemukan' });
});

// Body JSON rusak/kegedean: pesan umum, tanpa detail internal.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err && (err.type === 'entity.too.large' || err instanceof SyntaxError)) {
    return res.status(400).json({ status: 'error', message: 'Permintaan tidak valid' });
  }
  return serverError(res, err);
});

if (require.main === module) {
  const port = process.env.PORT || 5000;
  app.listen(port, () => console.log(`MAK-YATASHI jalan di http://localhost:${port}`));
}

module.exports = app;