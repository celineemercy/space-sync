export type AuthUser = {
  userId: string;
  email: string;
  role: 'STUDENT' | 'ADMIN';
  expiresAt?: number;
  authType?: 'bearer' | 'web';
  sessionId?: string;
};
