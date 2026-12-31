import type { Prisma, RoomStatus } from '../generated/prisma/client.js';

export const roomSummaryInclude = {
  roomFacilities: {
    include: { facility: true },
    orderBy: { facility: { name: 'asc' } },
  },
  _count: {
    select: { images: true },
  },
} satisfies Prisma.RoomInclude;

export const roomDetailInclude = {
  roomFacilities: {
    include: { facility: true },
    orderBy: { facility: { name: 'asc' } },
  },
  images: {
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  },
  _count: {
    select: { images: true },
  },
} satisfies Prisma.RoomInclude;

export const roomWithFacilities = roomDetailInclude;

type RoomImageRecord = {
  id: string;
  imageKey: string;
  imageMime: string;
  caption: string | null;
  sortOrder: number;
  isCover: boolean;
  updatedAt: Date;
};

type RoomRecord = {
  id: string;
  code: string;
  name: string;
  location: string;
  capacity: number;
  description: string | null;
  status?: RoomStatus;
  statusNote?: string | null;
  requiresApproval?: boolean;
  autoApproveMaxMinutes?: number | null;
  imageKey?: string | null;
  imageUpdatedAt?: Date | null;
  images?: RoomImageRecord[];
  _count?: { images?: number };
  roomFacilities: Array<{ facility: { id: string; name: string } }>;
};

export function toRoomDto(room: RoomRecord) {
  const hasLoadedImages = Array.isArray(room.images);
  const images = hasLoadedImages
    ? room.images!.map((image) => ({
        id: image.id,
        url: `/rooms/${room.id}/images/${image.id}?v=${image.updatedAt.getTime()}`,
        caption: image.caption,
        sortOrder: image.sortOrder,
        isCover: image.isCover,
      }))
    : undefined;
  const coverImage = images?.find((image) => image.isCover) ?? images?.[0];
  const previewImageUrl = coverImage
    ? coverImage.url
    : room.imageKey
      ? `/rooms/${room.id}/preview?v=${room.imageUpdatedAt?.getTime() ?? 1}`
      : null;
  const imageCount = hasLoadedImages
    ? images!.length
    : (room._count?.images ?? (room.imageKey ? 1 : 0));

  return {
    id: room.id,
    code: room.code,
    name: room.name,
    location: room.location,
    capacity: room.capacity,
    description: room.description,
    status: room.status ?? 'ACTIVE',
    statusNote: room.statusNote ?? null,
    requiresApproval: room.requiresApproval ?? true,
    autoApproveMaxMinutes: room.autoApproveMaxMinutes ?? null,
    previewImageUrl,
    imageCount,
    ...(images !== undefined ? { images } : {}),
    facilities: room.roomFacilities.map(({ facility }) => facility),
  };
}
