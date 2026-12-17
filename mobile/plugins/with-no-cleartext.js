const { withAndroidManifest } = require("expo/config-plugins");

/**
 * Disables cleartext HTTP traffic in release/APK Android builds while keeping
 * local development builds able to talk to http://10.0.2.2 or LAN servers.
 */
module.exports = function withNoCleartext(config) {
  const profile = process.env.EAS_BUILD_PROFILE;
  const enforceHttpsOnly = profile === "production" || profile === "apk";
  if (!enforceHttpsOnly) return config;

  return withAndroidManifest(config, (modConfig) => {
    const app = modConfig.modResults.manifest.application?.[0];
    if (app?.$) {
      app.$["android:usesCleartextTraffic"] = "false";
    }
    return modConfig;
  });
};
