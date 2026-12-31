export type User = {
  id: string;
  email: string;
  role?: "STUDENT" | "ADMIN";
  fullName?: string | null;
  studentId?: string | null;
};

export type Facility = {
  id: string;
  name: string;
};

export type RoomStatus = "ACTIVE" | "MAINTENANCE" | "DISABLED";

export type RoomImage = {
  id: string;
  url: string;
  caption: string | null;
  sortOrder: number;
  isCover: boolean;
};

export type Room = {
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
  previewImageUrl?: string | null;
  imageCount?: number;
  images?: RoomImage[];
  facilities: Facility[];
};

export type AdminUser = {
  id: string;
  email: string;
  role: "STUDENT" | "ADMIN";
  createdAt: string;
};

export type ReservationStatus =
  | "PENDING"
  | "CONFIRMED"
  | "REJECTED"
  | "EXPIRED"
  | "CANCELLED"
  | "NO_SHOW";

export type Reservation = {
  id: string;
  startsAt: string;
  endsAt: string;
  status: ReservationStatus;
  cancelledAt: string | null;
  checkedOutAt?: string | null;
  checkedInAt?: string | null;
  noShowAt?: string | null;
  createdAt: string;
  decidedAt?: string | null;
  decidedById?: string | null;
  rejectionReason?: string | null;
  pendingExpiresAt?: string | null;
  checkInWindow?: { opensAt: string; closesAt: string };
  policyReviewRequired?: boolean;
  purpose?: string | null;
  organization?: string | null;
  expectedAttendees?: number | null;
  document?: { name: string | null; mime: string | null; size: number | null } | null;
  room: Pick<Room, "id" | "code" | "name" | "location" | "capacity">;
};

export type AdminReservation = Reservation & {
  student: Pick<User, "id" | "email" | "fullName" | "studentId">;
};

export type LoginResponse = {
  accessToken: string;
  refreshToken?: string;
  user: User;
};

export type WebSessionResponse = {
  user: User;
  expiresAt: string;
  csrfToken: string;
};

export type AdminSetupStatus = {
  canSetup: boolean;
  requiresToken: boolean;
};

export type AvailabilityResponse = {
  startsAt: string;
  endsAt: string;
  rooms: Room[];
};

export type AvailabilityInput = {
  startsAt: string;
  endsAt: string;
  minCapacity?: number;
  facilityIds?: string[];
};

export type RoomSchedule = {
  date: string;
  timeZone: string;
  items: {
    id: string;
    kind: "class" | "reservation" | "pending" | "block" | "offer";
    startsAt: string;
    endsAt: string;
  }[];
};

export type CachedRoomSchedule = { schedule: RoomSchedule; updatedAt: string };

export type AdminClassSchedule = {
  id: string;
  roomId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  room: Pick<Room, "id" | "code" | "name" | "location">;
};
