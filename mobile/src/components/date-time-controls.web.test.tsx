import { fireEvent, render } from "@testing-library/react-native";
import { DateTimeControls } from "@/components/date-time-controls.web";

describe("DateTimeControls (web)", () => {
  it("ignores cleared empty date and time input values instead of producing Invalid Date", async () => {
    const initialDate = new Date(2026, 11, 15, 9, 0, 0, 0);
    const initialStart = new Date(2026, 11, 15, 9, 0, 0, 0);
    const initialEnd = new Date(2026, 11, 15, 11, 0, 0, 0);
    const onDateChange = jest.fn();
    const onStartChange = jest.fn();
    const onEndChange = jest.fn();

    const screen = await render(
      <DateTimeControls
        date={initialDate}
        startsAt={initialStart}
        endsAt={initialEnd}
        onDateChange={onDateChange}
        onStartChange={onStartChange}
        onEndChange={onEndChange}
      />,
    );

    await fireEvent(screen.getByLabelText("Date"), "change", { target: { value: "" } });
    await fireEvent(screen.getByLabelText("Start time"), "change", { target: { value: "" } });
    await fireEvent(screen.getByLabelText("End time"), "change", { target: { value: "" } });

    expect(Number.isFinite(onDateChange.mock.calls[0][0].getTime())).toBe(true);
    expect(onDateChange.mock.calls[0][0].getTime()).toBe(initialDate.getTime());
    expect(Number.isFinite(onStartChange.mock.calls[0][0].getTime())).toBe(true);
    expect(onStartChange.mock.calls[0][0].getTime()).toBe(initialStart.getTime());
    expect(Number.isFinite(onEndChange.mock.calls[0][0].getTime())).toBe(true);
    expect(onEndChange.mock.calls[0][0].getTime()).toBe(initialEnd.getTime());
  });
});
