import 'dotenv/config';
import assert from 'node:assert/strict';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../dist/generated/prisma/client.js';
import { hash } from '@node-rs/argon2';
const databaseUrl = new URL(process.env.DATABASE_URL);
if (!['localhost', '127.0.0.1'].includes(databaseUrl.hostname) || !databaseUrl.pathname.includes('features')) throw new Error('Use a disposable local features database');
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl.toString() }) });
const base = process.env.FEATURE_API_URL ?? 'http://localhost:3107/api/v1';
const accounts = [], rooms = [];
const prefix = `http-features-${Date.now()}`, password = 'Feature-test-pass-2026!';
async function request(path, token, method = 'GET', body, expected = 200) {
  const response = await fetch(`${base}${path}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }) }, ...(body ? { body: body instanceof FormData ? body : JSON.stringify(body) } : {}) });
  const value = await response.json(); assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(value)}`); return value;
}
const day = new Date(Date.now() + 2 * 86400000); day.setUTCHours(3, 0, 0, 0);
const slot = h => ({ startsAt: new Date(+day + h * 3600000).toISOString(), endsAt: new Date(+day + (h + 1) * 3600000).toISOString() });
function booking(roomId, h) { const body = new FormData(); for (const [key, value] of Object.entries({ roomId, ...slot(h) })) body.append(key, value); body.append('document', new Blob(['%PDF-1.7\npermission\n%%EOF'], { type: 'application/pdf' }), 'permit.pdf'); return body; }
try {
  for (const role of ['STUDENT', 'ADMIN', 'STUDENT']) accounts.push(await db.user.create({ data: { email: `${prefix}-${accounts.length}@example.test`, role, passwordHash: await hash(password) } }));
  const tokens = [];
  for (const account of accounts) tokens.push((await request('/auth/login', null, 'POST', { email: account.email, password }, 201)).accessToken);
  for (let i = 0; i < 2; i++) rooms.push((await db.room.create({ data: { code: `${prefix}-${i}`, name: 'HTTP test room', location: 'Test', capacity: 20 } })).id);
  const r = await request('/reservations', tokens[0], 'POST', booking(rooms[0], 0), 201);
  const edited = await request(`/reservation-changes/reservation/${r.id}`, tokens[0], 'POST', booking(rooms[1], 1), 201);
  assert.equal(edited.room.id, rooms[1]); assert.equal(edited.status, 'PENDING');
  await request(`/reservations/admin/${r.id}/approve`, tokens[1], 'PATCH');
  await request(`/reservation-changes/reservation/${r.id}`, tokens[0], 'POST', booking(rooms[0], 2), 201);
  const [change] = await request(`/reservation-changes?reservationId=${r.id}`, tokens[0]);
  assert.equal((await request('/reservation-changes/page?status=PENDING', tokens[1])).items[0].id, change.id);
  assert.equal((await request(`/reservation-changes?reservationId=${r.id}`, tokens[2])).length, 0);
  await request(`/reservation-changes/${change.id}/approve`, tokens[0], 'POST', {}, 403);
  await request(`/reservation-changes/${change.id}/approve`, tokens[1], 'POST', {}, 201);
  assert.equal((await request(`/reservations/${r.id}`, tokens[0])).room.id, rooms[0]);
  const alternatives = await request(`/rooms/alternatives?${new URLSearchParams({ roomId: rooms[0], reservationId: r.id, ...slot(2) })}`, tokens[0]); assert.ok(alternatives.suggestions.length);
  const photo = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=', 'base64');
  const form = new FormData(); form.append('roomId', rooms[0]); form.append('description', 'AC tidak dingin'); form.append('photo', new Blob([photo], { type: 'image/png' }), 'issue.png');
  const issue = await request('/facility-issues', tokens[0], 'POST', form, 201); assert.ok(issue.photo); assert.equal(issue.photoKey, undefined);
  const response = await fetch(`${base}/facility-issues/${issue.id}/photo`, { headers: { Authorization: `Bearer ${tokens[0]}` } }); assert.equal(response.status, 200); assert.equal((await response.arrayBuffer()).byteLength, photo.length);
  await request(`/facility-issues/${issue.id}/photo`, tokens[2], 'GET', undefined, 404);
  await request(`/facility-issues/${issue.id}`, tokens[1], 'PATCH', { status: 'IN_PROGRESS', note: 'Teknisi dijadwalkan' });
  await request(`/facility-issues/${issue.id}`, tokens[1], 'PATCH', { status: 'RESOLVED', note: 'Selesai diperbaiki' });
  assert.equal((await request(`/facility-issues/${issue.id}`, tokens[0])).updates.length, 3);
  await request('/facility-issues/page?status=INVALID', tokens[0], 'GET', undefined, 400);
  console.log('HTTP smoke passed: pending edit, confirmed change, approval, alternatives, photo privacy and report lifecycle.');
} finally {
  const ids = accounts.map(a => a.id);
  await db.reservationChangeRequest.deleteMany({ where: { reservation: { userId: { in: ids } } } });
  await db.facilityIssue.deleteMany({ where: { reporterId: { in: ids } } });
  await db.reservation.deleteMany({ where: { userId: { in: ids } } });
  await db.room.deleteMany({ where: { id: { in: rooms } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.$disconnect();
}
