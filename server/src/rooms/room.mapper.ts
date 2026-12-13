import type { RoomStatus } from '../generated/prisma/client.js';

export const roomWithFacilities = {
  roomFacilities: {
    include: { facility: true },
    orderBy: { facility: { name: 'asc' as const } },
  },
} as const;

type RoomRecord = {
  id: string;
  code: string;
  name: string;
  location: string;
  capacity: number;
  description: string | null;
  status?: RoomStatus;
  statusNote?: string | null;
  imageKey?: string | null;
  imageUpdatedAt?: Date | null;
  roomFacilities: Array<{ facility: { id: string; name: string } }>;
};

export function toRoomDto(room: RoomRecord) {
  return {
    id: room.id,
    code: room.code,
    name: room.name,
    location: room.location,
    capacity: room.capacity,
    description: room.description,
    status: room.status ?? 'ACTIVE',
    statusNote: room.statusNote ?? null,
    previewImageUrl: room.imageKey
      ? `/rooms/${room.id}/preview?v=${room.imageUpdatedAt?.getTime() ?? 1}`
      : null,
    facilities: room.roomFacilities.map(({ facility }) => facility),
  };
}
