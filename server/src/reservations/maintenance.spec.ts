import { ReservationsService } from './reservations.service.js';

const admin = { userId: 'admin', email: 'admin@example.test', role: 'ADMIN' as const };

it('admin reads do not issue maintenance writes', async () => {
  const updateMany = vi.fn();
  const service = new ReservationsService({ reservation: {
    updateMany, findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0), findUnique: vi.fn().mockResolvedValue(null),
  } } as never, {} as never);
  await expect(service.adminList(admin)).resolves.toMatchObject({ items: [], total: 0 });
  await expect(service.adminDetail(admin, 'missing')).rejects.toMatchObject({ response: { code: 'RESERVATION_NOT_FOUND' } });
  expect(updateMany).not.toHaveBeenCalled();
});

it('runs at startup and every minute, recovers after failure, and stops on destruction', async () => {
  vi.useFakeTimers();
  const updateMany = vi.fn().mockRejectedValueOnce(new Error('temporary failure')).mockResolvedValue({ count: 0 });
  const service = new ReservationsService({ reservation: { updateMany, findMany: vi.fn().mockResolvedValue([]) } } as never, {} as never);
  try {
    service.onModuleInit();
    await vi.advanceTimersByTimeAsync(0);
    expect(updateMany).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(updateMany).toHaveBeenCalledTimes(5);
    service.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(updateMany).toHaveBeenCalledTimes(5);
  } finally { service.onModuleDestroy(); vi.useRealTimers(); }
});

it('skips overlapping background sweeps while a query is still pending', async () => {
  vi.useFakeTimers();
  let finish!: (value: unknown) => void;
  const updateMany = vi.fn().mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  const service = new ReservationsService({ reservation: { updateMany, findMany: vi.fn().mockResolvedValue([]) } } as never, {} as never);
  try {
    service.onModuleInit();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(updateMany).toHaveBeenCalledTimes(1);
    finish({ count: 0 });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(updateMany).toHaveBeenCalledTimes(4);
  } finally { service.onModuleDestroy(); vi.useRealTimers(); }
});

it('cleans up orphaned room preview and gallery images during maintenance', async () => {
  vi.useFakeTimers();
  const cleanupRoomImages = vi.fn().mockResolvedValue(2);
  const service = new ReservationsService(
    {
      reservation: {
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        findMany: vi.fn().mockResolvedValue([]),
      },
      room: {
        findMany: vi.fn().mockResolvedValue([{ imageKey: 'room-key-1' }]),
      },
      roomImage: {
        findMany: vi.fn().mockResolvedValue([{ imageKey: 'gallery-key-2' }]),
      },
    } as never,
    {} as never,
    undefined,
    undefined,
    { cleanupOrphanedFiles: cleanupRoomImages } as never,
  );
  try {
    service.onModuleInit();
    await vi.advanceTimersByTimeAsync(0);
    expect(cleanupRoomImages).toHaveBeenCalledWith(
      new Set(['room-key-1', 'gallery-key-2']),
    );
  } finally {
    service.onModuleDestroy();
    vi.useRealTimers();
  }
});

it('uses a Redis TTL lock and detaches expired resolved/rejected facility issue photos', async () => {
  vi.useFakeTimers();
  const redisClient = {
    set: vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce('OK'),
    eval: vi.fn().mockResolvedValue(1),
  };
  const issueFindMany = vi.fn().mockResolvedValue([{ id: 'issue-old', photoKey: 'photo-old' }]);
  const issueUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
  const reservationUpdateMany = vi.fn().mockResolvedValue({ count: 0 });
  const service = new ReservationsService(
    {
      reservation: {
        updateMany: reservationUpdateMany,
        findMany: vi.fn().mockResolvedValue([]),
      },
      facilityIssue: {
        findMany: issueFindMany,
        updateMany: issueUpdateMany,
      },
    } as never,
    {} as never,
    undefined,
    undefined,
    undefined,
    undefined,
    { client: redisClient } as never,
  );
  try {
    service.onModuleInit();
    await vi.advanceTimersByTimeAsync(0);
    // First run skipped because Redis lock was held by another worker.
    expect(reservationUpdateMany).not.toHaveBeenCalled();
    expect(redisClient.eval).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(60_000);
    expect(issueFindMany).toHaveBeenCalledTimes(1);
    expect(issueUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { photoKey: null } }),
    );
    expect(redisClient.eval).toHaveBeenCalledTimes(1);
  } finally {
    service.onModuleDestroy();
    vi.useRealTimers();
  }
});

it('prunes expired refresh tokens and stale inbox notifications in bounded 500-row batches', async () => {
  vi.useFakeTimers();
  const refreshFindMany = vi.fn().mockResolvedValue([{ id: 'rt-1' }, { id: 'rt-2' }]);
  const refreshDeleteMany = vi.fn().mockResolvedValue({ count: 2 });
  const inboxFindMany = vi.fn().mockResolvedValue([{ id: 'inb-1' }]);
  const inboxDeleteMany = vi.fn().mockResolvedValue({ count: 1 });
  const service = new ReservationsService(
    {
      reservation: {
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        findMany: vi.fn().mockResolvedValue([]),
      },
      refreshToken: {
        findMany: refreshFindMany,
        deleteMany: refreshDeleteMany,
      },
      inboxNotification: {
        findMany: inboxFindMany,
        deleteMany: inboxDeleteMany,
      },
    } as never,
    {} as never,
  );
  try {
    service.onModuleInit();
    await vi.advanceTimersByTimeAsync(0);
    expect(refreshFindMany).toHaveBeenCalledWith(expect.objectContaining({ take: 500 }));
    expect(refreshDeleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['rt-1', 'rt-2'] } },
    });
    expect(inboxFindMany).toHaveBeenCalledWith(expect.objectContaining({ take: 500 }));
    expect(inboxDeleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['inb-1'] } },
    });
  } finally {
    service.onModuleDestroy();
    vi.useRealTimers();
  }
});
