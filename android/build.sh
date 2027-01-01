#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
: "${ANDROID_HOME:?Set ANDROID_HOME}"
: "${MYTWIN_KEYSTORE:?Set MYTWIN_KEYSTORE ke berkas privat di luar repo}"
tools="$ANDROID_HOME/build-tools/${BUILD_TOOLS:-35.0.0}"
platform="$ANDROID_HOME/platforms/android-35/android.jar"
: "${MYTWIN_HOST:?Set MYTWIN_HOST ke nama host HTTPS tanpa skema atau path}"
[[ "$MYTWIN_HOST" =~ ^[A-Za-z0-9.-]+$ ]] || exit 1
mkdir -p build/classes build/res/drawable build/res/values
printf '<resources><string name="server_host">%s</string></resources>' "$MYTWIN_HOST" > build/res/values/server.xml
cp ../desktop/ui/icon-192.png build/res/drawable/icon.png
javac -source 8 -target 8 -classpath "$platform" -d build/classes src/MainActivity.java
"$tools/d8" --min-api 24 --lib "$platform" --output build build/classes/id/mytwin/launcher/*.class
"$tools/aapt" package -f -M AndroidManifest.xml -S build/res -I "$platform" -F build/base.apk
(cd build && "$tools/aapt" add base.apk classes.dex)
"$tools/zipalign" -f 4 build/base.apk build/aligned.apk
"$tools/apksigner" sign --ks "$MYTWIN_KEYSTORE" --ks-key-alias "${MYTWIN_ALIAS:-mytwin}" --out build/MyTwin.apk build/aligned.apk
"$tools/apksigner" verify --verbose build/MyTwin.apk
"$tools/aapt" dump permissions build/MyTwin.apk
