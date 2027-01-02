const { withAppBuildGradle, withGradleProperties } = require("expo/config-plugins");

function upsertGradleProperty(properties, key, value) {
  const existing = properties.find((item) => item.type === "property" && item.key === key);
  if (existing) {
    existing.value = String(value);
  } else {
    properties.push({ type: "property", key, value: String(value) });
  }
}

/**
 * Keeps Android builds compact without removing app features:
 * - Drops emulator-only x86/x86_64 ABIs in release builds:
 *   - `apk` profile: arm64-v8a only (modern Android phones) + compressed jniLibs
 *   - `production` profile (Play Store AAB): arm64-v8a + armeabi-v7a (Play Store splits per device)
 * - Enables R8 code shrinking, resource shrinking, and PNG crunching
 * - Disables unused MLKit Document Scanner while keeping QR barcode scanning enabled
 * - Trims bundled AndroidX/Play Services translations to the 6 supported app locales
 */
module.exports = function withAndroidSizeOptimization(config) {
  const profile = process.env.EAS_BUILD_PROFILE;
  const isApk = profile === "apk";
  const isProduction = profile === "production";
  if (!isApk && !isProduction) return config;

  config = withGradleProperties(config, (modConfig) => {
    const props = modConfig.modResults;
    upsertGradleProperty(
      props,
      "reactNativeArchitectures",
      isApk ? "arm64-v8a" : "arm64-v8a,armeabi-v7a"
    );
    upsertGradleProperty(props, "android.enableMinifyInReleaseBuilds", "true");
    upsertGradleProperty(props, "android.enableShrinkResourcesInReleaseBuilds", "true");
    upsertGradleProperty(props, "android.enablePngCrunchInReleaseBuilds", "true");
    upsertGradleProperty(props, "expo.camera.document-scanner-enabled", "false");
    // For standalone sideload APKs, compress .so native libraries inside the APK zip
    // (Play Store production AAB keeps uncompressed page-aligned native libs for Android 15 16KB compliance)
    if (isApk) {
      upsertGradleProperty(props, "expo.useLegacyPackaging", "true");
    }
    return modConfig;
  });

  config = withAppBuildGradle(config, (modConfig) => {
    let contents = modConfig.modResults.contents;

    // Limit bundled AndroidX / Play Services localized resources to our 6 locales
    if (!contents.includes("resourceConfigurations")) {
      contents = contents.replace(
        /(defaultConfig\s*\{)/,
        `$1\n        resourceConfigurations += ["en", "id", "ja", "zh", "ko", "th"]`
      );
    }

    modConfig.modResults.contents = contents;
    return modConfig;
  });

  return config;
};
