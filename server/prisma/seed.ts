import 'dotenv/config';
import { hash } from '@node-rs/argon2';
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, ReservationStatus, UserRole } from '../src/generated/prisma/client.js';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL is required to seed space-sync.');
}

const demoEmail = (process.env.SEED_DEMO_EMAIL ?? 'student@example.test').trim().toLowerCase();
const demoPassword = process.env.SEED_DEMO_PASSWORD;
if (!demoPassword || demoPassword.length < 10) {
  throw new Error('SEED_DEMO_PASSWORD must contain at least 10 characters.');
}
const seedPassword: string = demoPassword;
const seedAdminEmail = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
const seedAdminPassword = process.env.SEED_ADMIN_PASSWORD;
if (seedAdminEmail && (!seedAdminPassword || seedAdminPassword.length < 12)) {
  throw new Error('SEED_ADMIN_PASSWORD must contain at least 12 characters when SEED_ADMIN_EMAIL is set.');
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});

function nextWeekdayUtc(dayOfWeek: number, hour: number): Date {
  const value = new Date();
  value.setUTCHours(hour, 0, 0, 0);
  const daysAhead = ((dayOfWeek - value.getUTCDay() + 7) % 7) || 7;
  value.setUTCDate(value.getUTCDate() + daysAhead);
  return value;
}

function escapeSvg(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

async function generateSeedRoomPreview(
  directory: string,
  room: { id: string; code: string; name: string; location: string; capacity: number },
  palette: [string, string],
): Promise<string> {
  const imageKey = `seed-${room.id}.webp`;
  const target = join(directory, imageKey);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${palette[0]}"/>
        <stop offset="100%" stop-color="${palette[1]}"/>
      </linearGradient>
    </defs>
    <rect width="960" height="540" fill="url(#bg)"/>
    <circle cx="820" cy="110" r="190" fill="rgba(255,255,255,0.08)"/>
    <circle cx="150" cy="480" r="220" fill="rgba(255,255,255,0.06)"/>
    <rect x="64" y="64" width="160" height="44" rx="22" fill="rgba(15,23,42,0.45)"/>
    <text x="144" y="93" text-anchor="middle" font-family="sans-serif" font-size="22" font-weight="700" fill="#FFFFFF">${escapeSvg(room.code)}</text>
    <text x="64" y="370" font-family="sans-serif" font-size="44" font-weight="700" fill="#FFFFFF">${escapeSvg(room.name)}</text>
    <text x="64" y="422" font-family="sans-serif" font-size="26" fill="rgba(255,255,255,0.86)">${escapeSvg(room.location)} · ${room.capacity} seats</text>
  </svg>`;
  await sharp(Buffer.from(svg)).webp({ quality: 82 }).toFile(target);
  return imageKey;
}

function addHours(value: Date, hours: number): Date {
  return new Date(value.getTime() + hours * 60 * 60 * 1000);
}

async function main() {
  const passwordHash = await hash(seedPassword);
  const secondPasswordHash = await hash(`${seedPassword}-second`);

  const changedAt = new Date();
  const resetSessions = {
    passwordChangedAt: changedAt,
    sessionVersion: { increment: 1 },
    webSessions: { deleteMany: {} },
    refreshTokens: { updateMany: { where: { revokedAt: null }, data: { revokedAt: changedAt } } },
  };
  const student = await prisma.user.upsert({
    where: { email: demoEmail },
    update: { ...resetSessions, passwordHash, role: UserRole.STUDENT },
    create: { id: 'user-demo-student', email: demoEmail, passwordHash, role: UserRole.STUDENT },
  });

  const secondStudent = await prisma.user.upsert({
    where: { email: 'second.student@example.test' },
    update: { ...resetSessions, passwordHash: secondPasswordHash },
    create: {
      id: 'user-demo-second',
      email: 'second.student@example.test',
      passwordHash: secondPasswordHash,
    },
  });

  if (seedAdminEmail && seedAdminPassword) {
    const adminPasswordHash = await hash(seedAdminPassword);
    await prisma.user.upsert({
      where: { email: seedAdminEmail },
      update: { ...resetSessions, passwordHash: adminPasswordHash, role: UserRole.ADMIN },
      create: {
        email: seedAdminEmail,
        passwordHash: adminPasswordHash,
        role: UserRole.ADMIN,
      },
    });
    console.info(`Seeded space-sync admin account for ${seedAdminEmail}.`);
  }

  const facilities = [
    ['facility-projector', 'Projector'],
    ['facility-whiteboard', 'Whiteboard'],
    ['facility-ac', 'Air Conditioning'],
    ['facility-power', 'Power Outlets'],
    ['facility-video', 'Video Conference'],
  ] as const;

  for (const [id, name] of facilities) {
    await prisma.facility.upsert({ where: { id }, update: { name }, create: { id, name } });
  }

  const rooms = [
    {
      id: 'room-a101',
      code: 'A-101',
      name: 'Discussion Room A101',
      location: 'Building A, Floor 1',
      capacity: 6,
      description: 'A compact room for small group discussions.',
      facilityIds: ['facility-whiteboard', 'facility-ac', 'facility-power'],
    },
    {
      id: 'room-a202',
      code: 'A-202',
      name: 'Collaboration Room A202',
      location: 'Building A, Floor 2',
      capacity: 12,
      description: 'A flexible collaboration room with presentation equipment.',
      facilityIds: ['facility-projector', 'facility-whiteboard', 'facility-ac', 'facility-power'],
    },
    {
      id: 'room-b105',
      code: 'B-105',
      name: 'Study Room B105',
      location: 'Building B, Floor 1',
      capacity: 4,
      description: 'A quiet room suited to focused study.',
      facilityIds: ['facility-whiteboard', 'facility-power'],
    },
    {
      id: 'room-b301',
      code: 'B-301',
      name: 'Seminar Room B301',
      location: 'Building B, Floor 3',
      capacity: 30,
      description: 'A larger room for seminars and organization meetings.',
      facilityIds: ['facility-projector', 'facility-whiteboard', 'facility-ac', 'facility-power', 'facility-video'],
    },
    {
      id: 'room-library-1',
      code: 'LIB-01',
      name: 'Library Group Room 1',
      location: 'Library, Floor 2',
      capacity: 8,
      description: 'A group study room near the main collection.',
      facilityIds: ['facility-whiteboard', 'facility-ac', 'facility-power'],
    },
    {
      id: 'room-library-2',
      code: 'LIB-02',
      name: 'Library Media Room',
      location: 'Library, Floor 2',
      capacity: 10,
      description: 'A media-enabled room for hybrid group activities.',
      facilityIds: ['facility-projector', 'facility-ac', 'facility-power', 'facility-video'],
    },
  ];

  const roomPalettes: Record<string, [string, string]> = {
    'room-a101': ['#1E3A8A', '#2563EB'],
    'room-a202': ['#0F766E', '#14B8A6'],
    'room-b105': ['#312E81', '#6366F1'],
    'room-b301': ['#7C2D12', '#EA580C'],
    'room-library-1': ['#14532D', '#16A34A'],
    'room-library-2': ['#581C87', '#9333EA'],
  };
  const previewDir = join(
    resolve(process.env.DOCUMENT_STORAGE_DIR ?? join(process.cwd(), 'private-documents')),
    'room-previews',
  );
  await mkdir(previewDir, { recursive: true });

  for (const room of rooms) {
    const { facilityIds, ...data } = room;
    await prisma.room.upsert({ where: { id: room.id }, update: data, create: data });
    await prisma.roomFacility.deleteMany({ where: { roomId: room.id } });
    await prisma.roomFacility.createMany({
      data: facilityIds.map((facilityId) => ({ roomId: room.id, facilityId })),
    });
    const existingImages = await prisma.roomImage.count({ where: { roomId: room.id } });
    if (existingImages === 0) {
      const imageKey = await generateSeedRoomPreview(
        previewDir,
        room,
        roomPalettes[room.id] ?? ['#1E3A8A', '#2563EB'],
      );
      const now = new Date();
      await prisma.roomImage.upsert({
        where: { imageKey },
        update: {
          roomId: room.id,
          imageMime: 'image/webp',
          caption: `${room.name} (${room.location})`,
          sortOrder: 0,
          isCover: true,
        },
        create: {
          id: `seed-img-${room.id}`,
          roomId: room.id,
          imageKey,
          imageMime: 'image/webp',
          caption: `${room.name} (${room.location})`,
          sortOrder: 0,
          isCover: true,
        },
      });
      await prisma.room.update({
        where: { id: room.id },
        data: { imageKey, imageMime: 'image/webp', imageUpdatedAt: now },
      });
    }
  }

  const mondayStart = nextWeekdayUtc(1, 2); // 09:00 Asia/Jakarta
  const tuesdayStart = nextWeekdayUtc(2, 6); // 13:00 Asia/Jakarta
  const schedules = [
    { id: 'schedule-a101', roomId: 'room-a101', title: 'Programming Fundamentals', startsAt: mondayStart, endsAt: addHours(mondayStart, 2) },
    { id: 'schedule-a202', roomId: 'room-a202', title: 'Database Systems', startsAt: tuesdayStart, endsAt: addHours(tuesdayStart, 2) },
    { id: 'schedule-b301', roomId: 'room-b301', title: 'Guest Lecture', startsAt: mondayStart, endsAt: addHours(mondayStart, 3) },
  ];

  for (const schedule of schedules) {
    await prisma.classSchedule.upsert({ where: { id: schedule.id }, update: schedule, create: schedule });
  }

  const reservationStart = nextWeekdayUtc(3, 3); // 10:00 Asia/Jakarta
  await prisma.reservation.upsert({
    where: { id: 'reservation-seeded-conflict' },
    update: {
      userId: secondStudent.id,
      roomId: 'room-library-1',
      startsAt: reservationStart,
      endsAt: addHours(reservationStart, 2),
      status: ReservationStatus.CONFIRMED,
      cancelledAt: null,
    },
    create: {
      id: 'reservation-seeded-conflict',
      userId: secondStudent.id,
      roomId: 'room-library-1',
      startsAt: reservationStart,
      endsAt: addHours(reservationStart, 2),
      status: ReservationStatus.CONFIRMED,
    },
  });

  console.info(`Seeded space-sync demo data for ${student.email}.`);
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
