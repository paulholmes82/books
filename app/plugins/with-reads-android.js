// Expo config plugin: Android build settings that survive `expo prebuild --clean`.
//
// 1. Release signing with your own key. The key's location and passwords are
//    read from ~/.gradle/gradle.properties on the build machine (never git):
//      READS_KEYSTORE=/Users/you/.android/reads-release.jks
//      READS_KEYSTORE_PASSWORD=...
//      READS_KEY_ALIAS=reads
//      READS_KEY_PASSWORD=...
//    Without them, release builds fall back to the debug key (as before).
// 2. Build for 64-bit ARM phones only, which is nearly every Android phone
//    from the last decade: a much smaller APK and a faster build.
const { withAppBuildGradle, withGradleProperties } = require('expo/config-plugins');

const SIGNING = `
        release {
            if (project.hasProperty('READS_KEYSTORE')) {
                storeFile file(READS_KEYSTORE)
                storePassword READS_KEYSTORE_PASSWORD
                keyAlias READS_KEY_ALIAS
                keyPassword READS_KEY_PASSWORD
            }
        }`;

function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let g = cfg.modResults.contents;
    if (!g.includes('READS_KEYSTORE')) {
      // Add a "release" signing config after the debug one...
      g = g.replace(/(signingConfigs\s*\{\s*debug\s*\{[^}]*\})/, `$1${SIGNING}`);
      // ...and use it for release builds when the key is configured.
      g = g.replace(
        /(release\s*\{[^{}]*?)signingConfig signingConfigs\.debug/,
        "$1signingConfig project.hasProperty('READS_KEYSTORE') ? signingConfigs.release : signingConfigs.debug",
      );
      if (!g.includes("signingConfigs.release : signingConfigs.debug")) {
        throw new Error('with-reads-android: could not find the release signing config in app/build.gradle');
      }
    }
    cfg.modResults.contents = g;
    return cfg;
  });
}

function withArm64Only(config) {
  return withGradleProperties(config, (cfg) => {
    const items = cfg.modResults.filter((i) => !(i.type === 'property' && i.key === 'reactNativeArchitectures'));
    items.push({ type: 'property', key: 'reactNativeArchitectures', value: 'arm64-v8a' });
    cfg.modResults = items;
    return cfg;
  });
}

module.exports = (config) => withArm64Only(withReleaseSigning(config));
// For tests.
module.exports.SIGNING = SIGNING;
