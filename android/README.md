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

This produces `AajaKati-1.0.0.apk`, signed with a locally generated debug
key unless `AAJA_KATI_KEYSTORE` points to a release keystore. Use a proper
release keystore before Play Store submission.
