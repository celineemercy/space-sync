import { ApiException } from '../common/api-exception.js';
import type { Prisma } from '../generated/prisma/client.js';

export type SessionAccount = {
  id: string;
  email: string;
  role: 'STUDENT' | 'ADMIN';
  sessionVersion: number;
};

export function sessionInvalid() {
  return new ApiException(
    401,
    'SESSION_INVALID',
    'Your session has expired. Please sign in again.',
  );
}

export async function lockSessionAccount(
  tx: Prisma.TransactionClient,
  id: string,
) {
  const [account] = await tx.$queryRaw<SessionAccount[]>`
    SELECT "id", "email", "role"::text AS "role", "sessionVersion" FROM "User" WHERE "id" = ${id} FOR UPDATE
  `;
  return account;
}
