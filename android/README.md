# Aaja Kati? — Android

Offline Android build of Aaja Kati?. Created by Ravi Yadav
(github.com/08raviyadav). MIT — see `../LICENSE` and `../NOTICE`.

- Same features and local data model as the web app, bundled in the APK.
- No account, no ads, no analytics. Internet is used only for signed update checks/downloads; hisab data is never sent anywhere.
- Backup/CSV export uses Android's save-file picker; restore and receipt
  photos use the system file/photo picker.
- Evening reminder uses a local Android notification when enabled in Settings.

## Build

Requires an Android SDK (platform + build-tools) and JDK 17+:

```sh
./build-apk.sh
```

This produces `AajaKati-<version>.apk`, signed with a locally generated debug
key unless `AAJA_KATI_KEYSTORE` points to a release keystore. Use a proper
release keystore before Play Store submission.

## Updates keep your data

Android keeps app data on update when the package name and signing
certificate stay the same, and the new APK is installed over the old app
(no uninstall, no clear-data). `build-apk.sh` therefore keeps the signing
keystore outside the build folder at
`~/workspace/.aaja-kati-signing/aaja-kati.keystore` (override with
`AAJA_KATI_KEYSTORE`). Back that file up privately — losing it means future
APKs cannot update the installed app, and users would have to uninstall
(which erases local data) unless they first export a backup in Settings.
Every release must also increase `android:versionCode`.

## Updates: basic OTA + feature APK

- **Basic updates** (small web-bundle fixes: `index.html`, `styles.css`,
  `app.js`) download over the air from `https://aaja-kati.pages.dev/update.json`,
  are SHA-256 + RSA-signature verified, and apply inside the app without
  reinstalling. Settings shows Android/basic versions, a manual
  **Check for updates** button, and an OTA reset when an OTA bundle is active.
- **Feature updates** (new native capability) download the signed APK file,
  verify its SHA-256, then open Android's installer. Android may ask once to
  allow installs from Aaja Kati.
- Generate the signed manifest with `../tools/make-update-manifest.py`.
  The update private key lives outside the repo at
  `~/.aaja-kati-signing/update-private.pem` — back it up privately with the
  APK signing keystore; never commit either.
