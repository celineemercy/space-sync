import { parseClassScheduleCsv } from "./csv-schedule";

describe("parseClassScheduleCsv", () => {
  it("parses header + valid rows with optional repeatWeeks", () => {
    const csv = [
      "roomCode,title,date,startTime,endTime,repeatWeeks",
      "r101,Algorithms 101,2027-01-11,08:00,10:00,14",
      "R102,Databases,2027-01-12,13:00,15:00",
    ].join("\n");

    const result = parseClassScheduleCsv(csv);
    expect(result.error).toBeNull();
    expect(result.rows).toEqual([
      {
        roomCode: "R101",
        title: "Algorithms 101",
        date: "2027-01-11",
        startTime: "08:00",
        endTime: "10:00",
        repeatWeeks: 14,
      },
      {
        roomCode: "R102",
        title: "Databases",
        date: "2027-01-12",
        startTime: "13:00",
        endTime: "15:00",
      },
    ]);
  });

  it("reports row-level format errors", () => {
    const badDate = parseClassScheduleCsv("R101,Math,11-01-2027,08:00,10:00");
    expect(badDate.error).toMatch(/YYYY-MM-DD/);
    expect(badDate.rows).toEqual([]);

    const badWeeks = parseClassScheduleCsv("R101,Math,2027-01-11,08:00,10:00,99");
    expect(badWeeks.error).toMatch(/repeatWeeks/);

    const impossibleDate = parseClassScheduleCsv("R101,Math,2027-02-31,08:00,10:00");
    expect(impossibleDate.error).toMatch(/YYYY-MM-DD/);

    const reversedTime = parseClassScheduleCsv("R101,Math,2027-01-11,10:00,08:00");
    expect(reversedTime.error).toMatch(/after startTime/);
  });

  it("supports RFC-4180 quoted titles containing commas", () => {
    const result = parseClassScheduleCsv(
      'R101,"Algorithms, Part 1",2027-01-11,08:00,10:00,4',
    );
    expect(result.error).toBeNull();
    expect(result.rows).toEqual([
      {
        roomCode: "R101",
        title: "Algorithms, Part 1",
        date: "2027-01-11",
        startTime: "08:00",
        endTime: "10:00",
        repeatWeeks: 4,
      },
    ]);
  });
});
