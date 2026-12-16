# Bus crew app (Android)

`mobile/crew-app` is the Android app of a school bus's driver and attendant (Capacitor 8). The screens are bundled
in the app (`src/`, plain TypeScript, in Arabic, French and English). The bus's position is taken by the phone
itself, in a foreground service (`android/app/src/main/java/ma/algharbtech/crew/`). This means it keeps working with
the screen off or another app open, until the trip is ended.

## How it works

- **First launch.** The crew member types their school's address. Typing `alamal` opens
  `https://alamal.<ROOT_DOMAIN>`, and a full link also works.
- **Sign-in.** They sign in with their own crew account: mobile number or e-mail, plus password, plus the
  authenticator code if they turned it on. This goes through `POST /api/crew-app`.
  - Only bus crew get in.
  - Their Odoo key lasts 30 days (`algharb_frontend_auth`, `app=True`).
  - The app keeps the sealed session encrypted with an Android Keystore key, and sends it as a Bearer token to
    `/api/bus`.
  - The director's "Sign out of all devices" removes the key, and the app then asks to sign in again.
- **Starting a trip.** It asks for the location permission, then starts the tracking service.
  - The service keeps every position in a small SQLite store on the phone.
  - Every 15 seconds it sends them, up to 200 at a time (`op: "positions"`). Each position is numbered, so the
    server counts a batch sent twice only once.
  - With no signal, positions wait on the phone and go out when the network is back.
  - The service stops by itself when the trip is ended, from this phone, another one or the school.
- **Pupil marks.** Marks made offline wait in the app and are sent in order.

## Build

```
cd mobile/crew-app
npm ci
npm run check:i18n && npm run typecheck && npm test
npx esbuild src/main.ts --bundle --minify --outfile=www/app.js --define:ROOT_DOMAIN='"algharb.ma"'
npx cap sync android
cd android && ./gradlew assembleDebug      # needs JDK 21 and the Android SDK (compileSdk 36)
```

GitHub Actions (`.github/workflows/crew-app.yml`) builds the debug APK on each change and keeps it as a download of
the run. To build for another domain, use "Run workflow".

## Before Google Play

- **Developer account.** It must be in the company's name.
- **Upload key.** Create the upload key (`keytool -genkeypair ...`) and keep it out of the repository. Sign the
  release build (`./gradlew bundleRelease`) with it, and use Play App Signing.
- **Location foreground service declaration.** In Play Console, explain that the app shares the bus's position with
  the school and the parents during a trip the crew member starts, and stops at the end of the trip. Add a short
  video of starting and ending a trip.
- **Data safety.**
  - Precise location is collected during trips, sent to the school, and kept 7 days.
  - Name and phone number are used for the account.
  - Nothing is shared with third parties, and data is encrypted in transit.
- **Privacy policy URL.** Required because the app uses location.
- **Version.** Raise `versionCode` and `versionName` in `android/app/build.gradle` for each release.
