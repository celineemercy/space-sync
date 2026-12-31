import { buildReservationIcs } from "./calendar-export";
import type { Reservation } from "@/types/domain";

describe("buildReservationIcs", () => {
  it("generates a valid RFC 5545 VCALENDAR with UTC timestamps and escaped fields", () => {
    const booking: Reservation = {
      id: "res-123",
      startsAt: "2030-05-10T02:00:00.000Z",
      endsAt: "2030-05-10T04:00:00.000Z",
      status: "CONFIRMED",
      cancelledAt: null,
      createdAt: "2030-05-01T00:00:00.000Z",
      purpose: "Sprint demo, Q&A; wrap-up",
      organization: "Robotics Club",
      room: {
        id: "r1",
        code: "LAB-2",
        name: "Robotics Lab",
        location: "Building B, Floor 2",
        capacity: 20,
      },
    };

    const ics = buildReservationIcs(booking);
    expect(ics).toContain("BEGIN:VCALENDAR\r\n");
    expect(ics).toContain("UID:res-123@space-sync.local\r\n");
    expect(ics).toContain("DTSTART:20300510T020000Z\r\n");
    expect(ics).toContain("DTEND:20300510T040000Z\r\n");
    expect(ics).toContain("LOCATION:Building B\\, Floor 2\r\n");
    expect(ics).toContain("Purpose: Sprint demo\\, Q&A\\; wrap-up");
    expect(ics).toContain("END:VCALENDAR\r\n");
  });
});
