import * as ImageManipulator from "expo-image-manipulator";
import { Platform } from "react-native";

const COMPRESS_THRESHOLD_BYTES = 1_500_000;
const MAX_IMAGE_WIDTH = 1800;

export type CompressibleUpload = {
  uri: string;
  name: string;
  mimeType: string;
  size?: number;
  file?: File;
};

/**
 * Downscales & compresses large (>1.5 MB) JPEG/PNG images on native devices
 * before upload so mobile uploads succeed quickly on slow campus networks.
 * PDFs, small images, and web File uploads pass through untouched.
 */
export async function compressImageIfNeeded<T extends CompressibleUpload>(
  asset: T,
): Promise<T> {
  if (Platform.OS === "web") return asset;
  if (!asset.mimeType.startsWith("image/")) return asset;
  if (asset.size !== undefined && asset.size <= COMPRESS_THRESHOLD_BYTES) {
    return asset;
  }
  try {
    const result = await ImageManipulator.manipulateAsync(
      asset.uri,
      [{ resize: { width: MAX_IMAGE_WIDTH } }],
      {
        compress: 0.8,
        format: ImageManipulator.SaveFormat.JPEG,
      },
    );
    const nextName = asset.name.replace(/\.[^.]+$/, "") + ".jpg";
    return {
      ...asset,
      uri: result.uri,
      name: nextName,
      mimeType: "image/jpeg",
      size: undefined,
    };
  } catch {
    // Graceful fallback to original image if native manipulator is unavailable.
    return asset;
  }
}
