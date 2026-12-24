// src/config/jwt.ts
import jwt, { SignOptions } from 'jsonwebtoken';

// Secret JWT WAJIB berasal dari environment variable.
// Tidak ada fallback secret lemah/default di kode.
const WEAK_SECRETS = new Set([
  'secret',
  'access-secret',
  'refresh-secret',
  'jwt-secret',
  'your-secret',
  'your-access-secret',
  'your-refresh-secret',
  'change-me',
  'changeme',
]);

export function getJwtSecret(kind: 'access' | 'refresh'): string {
  const envName = kind === 'access' ? 'JWT_ACCESS_SECRET' : 'JWT_REFRESH_SECRET';
  const secret = process.env[envName];
  const isWeak =
    !secret || secret.length < 32 || WEAK_SECRETS.has(secret.toLowerCase());

  if (isWeak) {
    const message =
      `${envName} belum diatur atau terlalu lemah (minimal 32 karakter acak). ` +
      `Atur ${envName} di .env — contoh generate: openssl rand -hex 32`;
    if (process.env.NODE_ENV === 'production') {
      throw new Error(`Konfigurasi keamanan tidak valid: ${message}`);
    }
    // Di luar production tetap gagal jelas agar tidak ada token yang
    // ditandatangani dengan secret yang bisa ditebak.
    throw new Error(message);
  }
  return secret;
}

function expiresIn(envName: string, fallback: string): SignOptions['expiresIn'] {
  // jsonwebtoken menerima string durasi seperti '15m' / '7d' (format ms).
  return (process.env[envName] || fallback) as SignOptions['expiresIn'];
}

export class JwtConfig {
  private static instance: JwtConfig;

  private constructor() {}

  static getInstance(): JwtConfig {
    if (!JwtConfig.instance) {
      JwtConfig.instance = new JwtConfig();
    }
    return JwtConfig.instance;
  }

  generateAccessToken(payload: object): string {
    return jwt.sign(payload, getJwtSecret('access'), {
      expiresIn: expiresIn('JWT_ACCESS_EXPIRES_IN', '15m'),
    });
  }

  generateRefreshToken(payload: object): string {
    return jwt.sign(payload, getJwtSecret('refresh'), {
      expiresIn: expiresIn('JWT_REFRESH_EXPIRES_IN', '7d'),
    });
  }

  verifyAccessToken(token: string): jwt.JwtPayload | string {
    return jwt.verify(token, getJwtSecret('access'));
  }

  verifyRefreshToken(token: string): jwt.JwtPayload | string {
    return jwt.verify(token, getJwtSecret('refresh'));
  }

  decodeToken(token: string): jwt.JwtPayload | string | null {
    return jwt.decode(token);
  }
}
