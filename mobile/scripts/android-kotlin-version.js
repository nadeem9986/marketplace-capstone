'use strict';
// The Expo SDK 52 Android build stops at `:expo-modules-core:compileReleaseKotlin` with:
//   This version (1.5.15) of the Compose Compiler requires Kotlin version 1.9.25 but you appear
//   to be using Kotlin version 1.9.24
// because the Android template that `expo prebuild` downloads pins Kotlin 1.9.24 while shipping a
// Compose compiler that needs 1.9.25. The template comes from npm at prebuild time, so it can
// differ between machines; this makes the version explicit either way.
// Run after `expo prebuild --platform android`, before Gradle.
const fs = require('node:fs');
const path = require('node:path');

const WANTED = '1.9.25';
const android = path.join(__dirname, '..', 'android');
const buildGradle = path.join(android, 'build.gradle');
const gradleProperties = path.join(android, 'gradle.properties');

if (!fs.existsSync(buildGradle)) {
  console.error('android/build.gradle is not there: run "npx expo prebuild --platform android" first.');
  process.exit(1);
}
const build = fs.readFileSync(buildGradle, 'utf8');

if (/findProperty\(\s*['"]android\.kotlinVersion['"]\s*\)/.test(build)) {
  // Newer template: the version comes from a Gradle property, so set it there.
  const props = fs.existsSync(gradleProperties) ? fs.readFileSync(gradleProperties, 'utf8') : '';
  const line = /^android\.kotlinVersion=.*$/m;
  const next = line.test(props)
    ? props.replace(line, `android.kotlinVersion=${WANTED}`)
    : `${props.replace(/\n*$/, '\n')}android.kotlinVersion=${WANTED}\n`;
  fs.writeFileSync(gradleProperties, next);
  console.log(`android.kotlinVersion=${WANTED} in android/gradle.properties`);
  process.exit(0);
}

const pinned = /kotlinVersion\s*=\s*['"]([^'"]+)['"]/.exec(build);
if (pinned) {
  if (pinned[1] === WANTED) {
    console.log(`kotlinVersion is already ${WANTED}`);
    process.exit(0);
  }
  fs.writeFileSync(buildGradle, build.replace(pinned[0], `kotlinVersion = '${WANTED}'`));
  console.log(`kotlinVersion ${pinned[1]} -> ${WANTED} in android/build.gradle`);
  process.exit(0);
}

console.error('Neither a kotlinVersion pin nor an android.kotlinVersion property was found. The Expo template changed; check which Kotlin version its Compose compiler needs.');
process.exit(1);
