import { PrismaClient } from '@prisma/client';

// Singleton PrismaClient — satu instance untuk seluruh aplikasi
// (menghindari kehabisan koneksi saat hot-reload di development).
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

export const connectDB = async (): Promise<boolean> => {
  try {
    await prisma.$connect();
    console.log('📦 Database connected successfully');
    return true;
  } catch (error) {
    console.error(
      '❌ Database connection failed:',
      error instanceof Error ? error.message : error
    );
    return false;
  }
};

export const disconnectDB = async (): Promise<void> => {
  await prisma.$disconnect();
};

export default prisma;
