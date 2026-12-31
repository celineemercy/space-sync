# space-sync Mobile

Expo SDK 58 / React Native client (Android & Web) for **space-sync**.

## Local Setup

Start PostgreSQL, Redis, and the API from the repository root first:

```bash
docker compose --profile full up -d --build
docker compose --profile full exec server npm run db:seed
```

Then configure and start the mobile client:

```bash
cp .env.example .env
npm ci
npm start
```

> `.env.example` defaults to `http://10.0.2.2:3000/api/v1` (Android emulator host alias). On a physical Android device, set `EXPO_PUBLIC_API_URL` to your computer's LAN IP (for example `http://192.168.1.20:3000/api/v1`) or your deployed HTTPS API URL.

## Quality Checks

```bash
npm run typecheck
npm run lint
npm test
npx expo export --platform android
npx expo export --platform web
```

## Builds & Play Store Releases

`eas.json` defines two Android profiles:

- **`apk`** — internal preview APK (`npx eas-cli build --platform android --profile apk`)
- **`production`** — signed Play Store Android App Bundle (`.aab`) with OTA update channel (`npx eas-cli build --platform android --profile production`, or trigger `.github/workflows/release-playstore.yml`)

See [`../docs/play-store-checklist.md`](../docs/play-store-checklist.md) for Data Safety mapping, rollout stages, and QA steps. Never commit `.env`, signing keys, `.apk`, or `.aab` artifacts.
