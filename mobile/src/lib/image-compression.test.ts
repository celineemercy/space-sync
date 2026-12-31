import { compressImageIfNeeded } from "./image-compression";

jest.mock("expo-image-manipulator", () => ({
  SaveFormat: { JPEG: "jpeg" },
  manipulateAsync: jest.fn(async () => ({ uri: "file:///compressed.jpg" })),
}));

const { manipulateAsync } = jest.requireMock("expo-image-manipulator") as {
  manipulateAsync: jest.Mock;
};

describe("compressImageIfNeeded", () => {
  beforeEach(() => {
    manipulateAsync.mockClear();
  });

  it("skips PDFs and small images under 1.5 MB", async () => {
    const pdf = {
      uri: "file:///permit.pdf",
      name: "permit.pdf",
      mimeType: "application/pdf",
      size: 4_000_000,
    };
    expect(await compressImageIfNeeded(pdf)).toEqual(pdf);
    expect(manipulateAsync).not.toHaveBeenCalled();

    const smallImg = {
      uri: "file:///small.jpg",
      name: "small.jpg",
      mimeType: "image/jpeg",
      size: 500_000,
    };
    expect(await compressImageIfNeeded(smallImg)).toEqual(smallImg);
    expect(manipulateAsync).not.toHaveBeenCalled();
  });

  it("compresses large images over 1.5 MB to max 1800px JPEG", async () => {
    const largeImg = {
      uri: "file:///raw.png",
      name: "raw.png",
      mimeType: "image/png",
      size: 3_500_000,
    };
    const result = await compressImageIfNeeded(largeImg);
    expect(manipulateAsync).toHaveBeenCalledWith(
      "file:///raw.png",
      [{ resize: { width: 1800 } }],
      { compress: 0.8, format: "jpeg" },
    );
    expect(result).toMatchObject({
      uri: "file:///compressed.jpg",
      name: "raw.jpg",
      mimeType: "image/jpeg",
    });
  });
});
