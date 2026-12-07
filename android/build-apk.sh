#!/usr/bin/env bash
# Build Aaja Kati Android APK without Gradle/network: aapt2 + javac + d8.
# Created by Ravi Yadav (github.com/08raviyadav). MIT — see ../LICENSE.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
WEB="$(cd "$ROOT/.." && pwd)"
SDK="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-$HOME/workspace/android-tooling/sdk}}"
JAVA_HOME="${JAVA_HOME:-$HOME/workspace/android-tooling/jdk21}"
export PATH="$JAVA_HOME/bin:$PATH"
BUILD_TOOLS="$(ls -d "$SDK"/build-tools/* | sort -V | tail -1)"
PLATFORM="$(ls -d "$SDK"/platforms/android-* | sort -V | tail -1)"
ANDROID_JAR="$PLATFORM/android.jar"
OUT="$ROOT/build"
# Signing key MUST persist across builds: Android only updates an installed
# app (keeping its data) when package name + signing certificate match.
KEYSTORE="${AAJA_KATI_KEYSTORE:-$HOME/workspace/.aaja-kati-signing/aaja-kati.keystore}"
mkdir -p "$(dirname "$KEYSTORE")"
if [ ! -f "$KEYSTORE" ] && [ -f "$OUT/debug.keystore" ]; then cp "$OUT/debug.keystore" "$KEYSTORE"; fi
rm -rf "$OUT"; mkdir -p "$OUT/assets/icons" "$OUT/assets/vendor/ocr" "$OUT/classes" "$OUT/gen" "$OUT/dex"
cp "$WEB/index.html" "$WEB/styles.css" "$WEB/app.js" "$WEB/manifest.webmanifest" "$OUT/assets/"
cp "$WEB/icons/icon-192.png" "$WEB/icons/icon-512.png" "$OUT/assets/icons/"
cp "$WEB"/vendor/ocr/* "$OUT/assets/vendor/ocr/"
# No service worker inside the APK: assets are already offline.
"$BUILD_TOOLS/aapt2" compile --dir "$ROOT/app/src/main/res" -o "$OUT/res.zip"
"$BUILD_TOOLS/aapt2" link -o "$OUT/unsigned.apk" -I "$ANDROID_JAR" \
  --manifest "$ROOT/app/src/main/AndroidManifest.xml" -A "$OUT/assets" \
  --java "$OUT/gen" "$OUT/res.zip"
find "$ROOT/app/src/main/java" "$OUT/gen" -name '*.java' > "$OUT/sources.txt"
"$JAVA_HOME/bin/javac" -source 17 -target 17 -classpath "$ANDROID_JAR" \
  -d "$OUT/classes" @"$OUT/sources.txt"
"$BUILD_TOOLS/d8" --lib "$ANDROID_JAR" --min-api 26 --output "$OUT/dex" \
  $(find "$OUT/classes" -name '*.class')
(cd "$OUT/dex" && zip -q "$OUT/unsigned.apk" classes.dex)
"$BUILD_TOOLS/zipalign" -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"
if [ ! -f "$KEYSTORE" ]; then
  "$JAVA_HOME/bin/keytool" -genkeypair -keystore "$KEYSTORE" -storepass android \
    -keypass android -alias androiddebugkey -keyalg RSA -keysize 2048 \
    -validity 10000 -dname "CN=Android Debug,O=Aaja Kati,C=NP" >/dev/null
fi
VERSION="$(grep -o 'android:versionName="[^"]*"' "$ROOT/app/src/main/AndroidManifest.xml" | head -1 | cut -d'"' -f2)"
APK="$ROOT/AajaKati-$VERSION.apk"
"$BUILD_TOOLS/apksigner" sign --ks "$KEYSTORE" --ks-pass pass:android \
  --key-pass pass:android --out "$APK" "$OUT/aligned.apk"
"$BUILD_TOOLS/apksigner" verify --verbose "$APK"
echo "APK: $APK"
