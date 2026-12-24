// Enum aplikasi — sumber kebenaran tunggal adalah prisma/schema.prisma,
// di-re-export dari Prisma Client agar tidak ada definisi ganda yang bisa meleset.
export {
  RoleType,
  JenisKelamin,
  StatusPPDB,
  StatusAbsensi,
  Hari,
  StatusPeminjaman,
  StatusNotifikasi,
  TipeGaleri,
  StatusBerita,
} from '@prisma/client';
