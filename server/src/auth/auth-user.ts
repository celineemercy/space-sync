export type AuthUser = {
  userId: string;
  email: string;
  role: 'STUDENT' | 'ADMIN';
  expiresAt?: number;
  jti?: string;
  authType?: 'bearer' | 'web';
  sessionId?: string;
};
