# Google Play store assets

Assets and a checklist for submitting the PWA to Google Play as a **Trusted Web Activity** (TWA). These files are **not deployed** (they live outside `public/`); they're for uploading in the Play Console / building the Android wrapper.

## In this folder
- **`feature-graphic-1024x500.png`** — the Play "feature graphic" (required, 1024×500). Warm-theme, matches the site.
- **`feature-graphic.html`** — source for the above. Regenerate with:
  ```bash
  chromium --headless=new --disable-gpu --force-device-scale-factor=1 \
    --window-size=1024,500 --hide-scrollbars \
    --screenshot=store-assets/feature-graphic-1024x500.png \
    "file://$PWD/store-assets/feature-graphic.html"
  ```
- **`twa/`** — the source of the Android app. See [Rebuild the Android app](#rebuild-the-android-app).

## Listing assets — status
| Asset | Required | Status |
|-------|----------|--------|
| App icon 512×512 | yes | ✅ `store-assets/app-icon-512.png` (opaque, cream bg — flattened from `public/icons/icon-512.png`, whose 4% transparent corners can look off under Play's own mask). 512×512, 32-bit PNG. |
| Feature graphic 1024×500 | yes | ✅ this folder |
| Phone screenshots (2–8) | yes (≥2) | ✅ 3 in `store-assets/screenshots/` (`phone-1-moods`, `phone-2-animals`, `phone-3-famous` — live pages at 390×844 @2x) + the home/book `public/screenshots/mobile.png`. Regenerate: `chromium --headless=new --force-device-scale-factor=2 --window-size=390,844 --virtual-time-budget=5000 --screenshot=out.png https://kaomoji.fyi/kaomoji/happy/` |
| 7"/10" tablet screenshots | optional (required if the slot rejects phone shots) | ✅ 3 in `store-assets/screenshots/` (`tablet-1-moods`, `tablet-2-animals`, `tablet-3-love` — 1600×2560, 10:16 ratio 1.60 so it passes Play's "longest side ≤ 2× shortest" rule, which the tall 780×1688 phone shots fail). Regenerate: `chromium --headless=new --force-device-scale-factor=2 --window-size=800,1280 --virtual-time-budget=9000 --screenshot=out.png https://kaomoji.fyi/kaomoji/animals/` |
| Short description (≤80 chars) | yes | draft: *"Fast, offline kaomoji picker. Copy & paste 1,100+ Japanese emoticons."* (69) |
| Full description (≤4000) | yes | adapt the Product Hunt description from the plan file |
| Privacy policy URL | yes | ✅ `https://kaomoji.fyi/privacy/` (live) |

## TWA build checklist (Bubblewrap)
Steps 1–4 are how the app was first made. To build it again, use [Rebuild the Android app](#rebuild-the-android-app); do not run `bubblewrap init` again.

1. Install `@bubblewrap/cli` + JDK 17 + Android SDK (in a folder outside this repo).
2. `bubblewrap init --manifest https://kaomoji.fyi/manifest.webmanifest`
   - **packageId: `in.gfrm.kaomoji`** (reverse-DNS of gfrm.in; immutable once published)
   - **targetSdkVersion: 35** (Play requirement since 2025-08-31)
   - colors `#fdf6ea`; let it generate the keystore — **back up the keystore + passwords offsite immediately**.
3. `bubblewrap build` → `app-release-bundle.aab`. Get the upload-key SHA-256: `bubblewrap fingerprint list` (= **FP_UPLOAD**).
4. Create `public/.well-known/assetlinks.json` with package `in.gfrm.kaomoji` + FP_UPLOAD, commit/push, verify: `curl -i https://kaomoji.fyi/.well-known/assetlinks.json` → 200 JSON. *(Confirmed: Astro+Vite copy `public/.well-known/` to dist and CF Pages serves it.)*
5. Create the Play dev account ($25 + identity verification — can take days–weeks). **New personal accounts (post-2023-11-13) need 12 testers / 14-day closed test before production.**
6. Upload the AAB. Play App Signing re-signs with **its own** key → copy that **App-signing SHA-256 (FP_PLAY)** from Console → App integrity, and **add it to `assetlinks.json` alongside FP_UPLOAD** (both must be listed), commit/push. *Production verification only works after this step.*
7. **Data-safety form** — see the **Data safety declaration** section below. (As of 2026-06-06 the site sends an anonymous aggregate usage beacon, so this is **not** a "no data collected" app — declaring that would be a false statement and a policy violation.) Content rating: Everyone.
8. Verify the installed app opens **full-screen, no Chrome address bar** (`adb shell pm get-app-links in.gfrm.kaomoji` → `verified`).

> The long pole is **step 5** (account + verification + closed test = 2–4 weeks). Start it first; everything else is quick once it clears.

## Rebuild the Android app
The files in `twa/`:
- **`twa-manifest.json`** — the Bubblewrap settings (package id, colours, shortcuts, version). Bubblewrap makes the whole Android project from this one file, so the project itself is not in the repo.
- **`store_icon.png`** — the 512×512 icon Bubblewrap makes from the site's icon. `bubblewrap update` writes it again. (The icon to upload to Play is `app-icon-512.png`.)
- **`RELEASE_NOTES.md`** — the text of the [v1.0.0 GitHub release](https://github.com/gfrmin/kaomoji/releases/tag/v1.0.0). For a new version, change the file name and the SHA-256 in it.

**The signing key is not in this repo.** It is in the owner's keyring, base64-encoded, as `KAOMOJI_TWA_KEYSTORE_B64`, and is written back to a file before a build. Its password is in the same keyring. An update must be signed with this same key, or phones that have the app will refuse it.

`twa-manifest.json` expects the key at `./android.keystore` (`signingKey.path`), relative to the folder the build runs in. The file must be at that path, or pass `--signingKeyPath` to `bubblewrap build`. Do not commit an absolute path there.

Build in a folder outside this repo, so the key and the build output cannot be committed. From the repo root:
```bash
build=$(mktemp -d)
cp store-assets/twa/twa-manifest.json "$build/"
cd "$build"
(umask 077; secret-tool lookup service env key KAOMOJI_TWA_KEYSTORE_B64 | base64 -d > android.keystore)
bubblewrap update   # makes the Android project; asks for the new version name and adds 1 to appVersionCode
bubblewrap build    # asks for the key's password; writes app-release-signed.apk and app-release-bundle.aab
```
- To build the same version again, use `bubblewrap update --skipVersionUpgrade`.
- To avoid the password prompt, set `BUBBLEWRAP_KEYSTORE_PASSWORD` and `BUBBLEWRAP_KEY_PASSWORD` (both the same password) from the keyring.
- After a version change, copy `twa-manifest.json` back to `store-assets/twa/` and commit it. Then delete the build folder, because it holds the key.
- If Bubblewrap cannot find the JDK or the Android SDK, set them with `bubblewrap updateConfig --jdkPath <path> --androidSdkPath <path>`.
- `@bubblewrap/cli` and `@bubblewrap/core` 1.24.1 with JDK 17 give the same app as v1.0.0. Version 1.28.1 raises the oldest supported Android from 5.0 to 7.0 and the target SDK from 35 to 36.

## Signing key
The upload keystore (alias `android`, PKCS12, RSA-2048, 25-yr validity) is held **privately by the maintainer** and backed up offsite — it is **not** in this repo, and its passwords are **not** in this repo. Never commit a keystore or its passwords to this public repository.

- **Upload-key SHA-256 (FP_UPLOAD):** `B0:67:2B:36:50:9E:F4:5C:58:54:22:31:EA:0A:38:D8:A1:8E:7F:1B:B1:C6:C2:F6:D9:A0:D6:AB:A5:F3:47:F5` (public — it's the fingerprint served in `assetlinks.json`).
- This `FP_UPLOAD` is already in `public/.well-known/assetlinks.json` (live). After the first AAB upload, **append Play's app-signing SHA-256 (`FP_PLAY`)** — Play re-signs every distributed build (incl. closed-testing) with its own key, so `FP_PLAY` is what verifies the *installed* (Play) app.

## Data safety declaration (fill the Play form to match this)
The app is a TWA wrapping kaomoji.fyi, which sends a cookieless aggregate beacon (`functions/e.js` → Analytics Engine): the **kaomoji you copy** and the **terms you search**. There is **no IP, cookie, session, account, or device ID** stored, so nothing is linkable to a person.

- **Does the app collect or share user data?** → **Yes, collects** (data leaves the device). **Not shared** (Cloudflare is infrastructure/processor, not a third-party recipient).
- **Data types:** *App activity* → **App interactions** (copy events) and **In-app search history** (search terms). Nothing else (no personal info, no location, no identifiers).
- **Linked to identity?** → **No.** **Used for tracking?** → **No.**
- **Encrypted in transit?** → **Yes** (HTTPS). **Can users request deletion?** → there is no per-user data to delete (nothing is identified); answer per the form's options ("data isn't linked to a user").
- If you'd rather file the simpler "no data collected": set `ANALYTICS_EVENTS = false` in `src/consts.js`, redeploy, then the beacon is off and the app collects nothing.

## Store listing text (ready to paste)
- **App name:** `Kaomoji — Japanese Emoticons & Text Faces`
- **Short description (≤80):** `Fast, offline kaomoji picker. Copy & paste 1,100+ Japanese emoticons.` (69)
- **Full description (≤4000):**
```
Kaomoji is a fast, installable picker for Japanese emoticons (顔文字) — the text faces like ¯\_(ツ)_/¯, (╯°□°)╯︵ ┻━┻ and ʕ•ᴥ•ʔ that emoji just can't capture.

Search by feeling — "happy", "shrug", "table flip", "bear", "love" — tap once to copy, then paste anywhere: chats, captions, bios, comments, code reviews. Over 1,100 kaomoji across 26 categories, plus emoticons, emoji and symbols.

• Works offline. Install it and the whole picker works with no connection.
• No account, no ads, no tracking cookies. Your favourites and recents stay on your device.
• Fast. Built to be near-instant, with none of the clutter of other emoticon sites.
• Searchable by meaning, not just by glyph — so you find the face you mean.
• Build your own — the kaomoji Maker assembles a brand-new face from real parts.
• Open source.

Whether you want a cute kaomoji to soften a message, a flipping-table for the group chat, or a classic shrug, Kaomoji puts the right text face one tap away.
```
- **Categories:** Productivity / Tools. **Tags:** kaomoji, emoticons, text faces, emoji, 顔文字.
