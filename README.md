# Gezinshub

Android TV-app die van de TV een centrale hub in huis maakt. De app toont een online dashboard
(map `dashboard/`, gepubliceerd via GitHub Pages) en houdt zichzelf up-to-date.

## Eén keer installeren op de TV

1. Installeer **Downloader** (van AFTVnews) uit de Play Store op de TV.
2. Sta in de TV-instellingen toe dat Downloader apps mag installeren
   (Instellingen → Systeem / Apps → Beveiliging en beperkingen → Onbekende bronnen → Downloader aan).
3. Open Downloader en typ: `marcboone.github.io/android-TV-/hub.apk`
4. Kies **Installeren**. Klaar: Gezinshub staat nu tussen je apps.

## Updates

- **Dashboard** (`dashboard/`): na een push naar `main` staat de nieuwe versie binnen een paar minuten op de TV.
- **App zelf**: verhoog `versionCode` (en `versionName`) in `app/build.gradle`. De TV vraagt dan zelf
  "Bijwerken?". De eerste keer vraagt Android eenmalig of Gezinshub apps mag installeren.
- Met de **Menu**-knop van de afstandsbediening (of de knop op het dashboard) ververs je het dashboard
  en controleer je direct op updates.

## Hoe het werkt

- `.github/workflows/build.yml` bouwt bij elke push de APK, en publiceert `dashboard/`, `hub.apk` en
  `version.json` op GitHub Pages.
- De APK wordt ondertekend met een vaste sleutel uit de secrets `KEYSTORE_BASE64` en `KEYSTORE_PASSWORD`.
  Raakt die sleutel kwijt, dan moet de app één keer handmatig opnieuw geïnstalleerd worden.
- Het dashboard kan via `window.Hub` de app aanspreken: `appVersion()`, `checkForUpdate()`,
  `openUrl(url)` en `openApp(packageName)`.

## Afspraken van Google Home in de juiste agenda

Google Home zet ingesproken afspraken altijd in de hoofdagenda. Het script
`google-agenda/VerplaatsAfspraken.gs` draait in je eigen Google-account en verplaatst elke 5 minuten
afspraken met "Tobias", "David", "Herma"/"mama" of "iedereen"/"gezin" in de titel naar de agenda van
dat gezinslid. De installatiestappen staan bovenin het bestand. Het dashboard toont een afspraak die
tijdens het verplaatsen even in twee agenda's staat maar één keer (zelfde UID).
