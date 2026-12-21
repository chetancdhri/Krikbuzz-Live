import jwt from 'jsonwebtoken';
import { config } from '../config';

export type Role = 'fan' | 'admin';
export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export function signToken(u: AuthUser): string {
  return jwt.sign({ sub: u.id, email: u.email, name: u.name, role: u.role }, config.JWT_SECRET, {
    expiresIn: config.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
    algorithm: 'HS256',
  });
}

export function verifyToken(token: string): AuthUser | null {
  try {
    const p = jwt.verify(token, config.JWT_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload;
    if (!p.sub || (p.role !== 'fan' && p.role !== 'admin')) return null;
    return { id: String(p.sub), email: String(p.email), name: String(p.name), role: p.role };
  } catch {
    return null;
  }
}
