# Aaja Kati? — Android

Offline Android build of Aaja Kati?. Created by Ravi Yadav
(github.com/08raviyadav). MIT — see `../LICENSE` and `../NOTICE`.

- Same features and local data model as the web app, bundled in the APK.
- No internet permission, no account, no ads, no analytics.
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
