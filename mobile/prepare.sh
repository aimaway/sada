#!/usr/bin/env bash
# Cree le projet android/ ou ios/. Usage : SITE=https://votre-domaine APP_ID=ma.domaine.app ./prepare.sh android|ios
set -euo pipefail
cd "$(dirname "$0")"
platform=$1
[[ "$SITE" =~ ^https://[a-zA-Z0-9.-]+$ ]] || { echo "SITE doit etre de la forme https://domaine"; exit 1; }
[[ "$APP_ID" =~ ^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$ ]] || { echo "APP_ID invalide"; exit 1; }
cat > capacitor.config.json <<JSON
{ "appId": "$APP_ID", "appName": "TomoBily", "webDir": "dist-shell",
  "server": { "url": "$SITE/login", "cleartext": false, "errorPath": "index.html" } }
JSON
mkdir -p dist-shell assets
sed "s#__SITE__#$SITE/login#" www/index.html > dist-shell/index.html
cp ../public/icon-512.png assets/logo.png
npm install --no-audit --no-fund
npx cap add "$platform"
npx capacitor-assets generate "--$platform" --iconBackgroundColor '#059669' --splashBackgroundColor '#059669'
if [ "$platform" = android ]; then
  sed -i 's#</manifest>#    <uses-permission android:name="android.permission.RECORD_AUDIO" />\n    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />\n    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />\n    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />\n</manifest>#' android/app/src/main/AndroidManifest.xml
else
  plist=ios/App/App/Info.plist
  /usr/libexec/PlistBuddy -c "Add :NSMicrophoneUsageDescription string 'Pour envoyer une note vocale à un mécanicien ou dicter votre panne.'" "$plist"
  /usr/libexec/PlistBuddy -c "Add :NSLocationWhenInUseUsageDescription string 'Pour indiquer au mécanicien où se trouve votre voiture.'" "$plist"
  /usr/libexec/PlistBuddy -c "Add :NSCameraUsageDescription string 'Pour photographier une pièce ou votre voiture.'" "$plist"
  /usr/libexec/PlistBuddy -c "Add :NSPhotoLibraryUsageDescription string 'Pour joindre une photo.'" "$plist"
fi
npx cap sync "$platform"
