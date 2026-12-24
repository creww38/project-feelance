# project-feelance — Sistem Informasi Sekolah

Monorepo berisi beberapa bagian:

- `web-sekolah/backend/` — backend utama Express + TypeScript + Prisma (38 model: siswa, guru, absensi, nilai, jadwal, berita, PPDB, perpustakaan, dll.) + Supabase untuk fitur tertentu.
- `web-sekolah/api/index.js` — API serverless kecil (login) Express + Supabase.
- `index.js` + `dashboard.html` + `public/api-docs.html` — server root + dashboard + dokumentasi API.
- `style-terminal/` — template CodePen pihak ketiga (MIT), bukan kode utama.
- `soft-ui-design-system/` — kosong.

## Menjalankan backend

```bash
cd web-sekolah/backend
cp .env.example .env   # isi env di bawah
npm install
npx prisma generate
npm run dev            # atau: npm run build && npm start
```

Env wajib: `DATABASE_URL`, `JWT_ACCESS_SECRET` & `JWT_REFRESH_SECRET` (acak, minimal 32 karakter — secret lemah/default ditolak), `FRONTEND_URL` (origin frontend, boleh beberapa dipisah koma).
Env fitur Supabase: `SUPABASE_URL`, `SUPABASE_SECRET_KEY`.
Opsional: `REDIS_URL` (cache jadi no-op kalau Redis mati), `CLOUDINARY_*`, `SMTP_*`, `TEST_API_TOKEN` (buat script tes manual).

Server root: `node index.js` (butuh `JWT_ACCESS_SECRET`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`; `CORS_ORIGIN` kalau dashboard beda origin).

## Perbaikan 2026-12-24

- **Backend tidak bisa compile sama sekali** (~526 error): `tsconfig` invalid, repository gaya Prisma tapi `database.ts` mengekspor client Supabase, dan banyak dependensi hilang (`@prisma/client`, `cloudinary`, `redis`, `socket.io`, `date-fns`, `qrcode`, `sharp`, dll.). Sekarang `tsc --noEmit` bersih, build sukses, `prisma validate` valid, server start dan `/health` menjawab.
- **Keamanan JWT**: semua fallback `|| 'secret'` dibuang di backend, API serverless, dan server root. Secret wajib dari env; token lama hasil secret fallback tidak valid lagi. Token hardcoded di script tes diganti env `TEST_API_TOKEN` — token lama anggap bocor, rotasi di server.
- **CORS** dikunci ke `FRONTEND_URL`/`CORS_ORIGIN`, tidak lagi terbuka untuk semua origin.
- **Kebocoran data ditutup**: berita DRAFT tidak bisa dibaca publik, search publik tidak mengembalikan email user, cek PPDB tidak mengembalikan data pribadi lengkap, riwayat absensi dipaksa milik token sendiri, password hash tidak pernah keluar di response, error internal tidak bocor ke klien.
- **XSS**: dashboard + api-docs render data API pakai `textContent`/`escapeHtml`, inline `onclick` berisi data dihapus.
- Server production sekarang benar-benar listen (sebelumnya hanya non-production); Dockerfile yang tadinya kosong 0 byte ditulis multi-stage non-root; `jest.config.js` diperbaiki; `.gitignore` yang UTF-16 (tidak terbaca git, `.env` praktis tidak ter-ignore) ditulis ulang UTF-8.
- Password default siswa yang diketahui publik diganti acak bila admin tidak mengisi (siswa perlu reset untuk login pertama). Bcrypt 12 rounds dipertahankan.

## Masih terbuka

- Otorisasi role di server root belum ada: user login mana pun bisa CRUD berita dan melihat daftar user/guru/siswa. Perlu skema role yang jelas sebelum dibereskan.
- Endpoint yang butuh DB/Supabase belum dites end-to-end sampai env asli dipasang.
- Judul tab dashboard vs isi halaman beda nama sekolah; statistik dashboard masih angka contoh.
- Push ke GitHub menunggu akses GitHub App ke repo ini + persetujuan Crew.
