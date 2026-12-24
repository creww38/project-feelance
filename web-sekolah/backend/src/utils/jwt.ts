// backend/src/utils/jwt.ts
import jwt from 'jsonwebtoken';
import { getJwtSecret } from '../config/jwt';

export class JwtUtils {
  generateAccessToken(payload: object): string {
    return jwt.sign(payload, getJwtSecret('access'), {
      expiresIn: '15m',
    });
  }

  generateRefreshToken(payload: object): string {
    return jwt.sign(payload, getJwtSecret('refresh'), {
      expiresIn: '7d',
    });
  }

  verifyAccessToken(token: string): jwt.JwtPayload | string {
    return jwt.verify(token, getJwtSecret('access'));
  }

  verifyRefreshToken(token: string): jwt.JwtPayload | string {
    return jwt.verify(token, getJwtSecret('refresh'));
  }
}
