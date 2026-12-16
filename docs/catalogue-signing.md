# Signed game catalogue

Games stream into the app from `assets.game-scroll.com` on Cloudflare R2. Check `GS_CATALOGUE_MODE` in
`.env` and `catalogue-mode.json` in a release build. **Legacy mode is unsigned.** In signed mode the
app only runs games in a catalogue signed in CI with the project's private key.
Public build workflows set `GS_RELEASE=1`. Release builds refuse a missing or conflicting mode,
a bundled games path, and a missing or malformed public key in signed mode.
Each release workflow also compares the packaged `catalogue-mode.json` against the configured
mode, games host and public key fingerprint. Run `node scripts/release-status.mjs dist` on a local release
build. The Android check reads this file from the APK or AAB. The iOS check uses the packaged
app's `public` directory. Web and desktop check the web build going into the release.

The apps and games can publish independently. For a signed app release, `--publishing` verifies
the live signed catalogue from the packaged host and checks the first compatible feed game
against the release's kit exports, API, location levels and palettes. It checks that game's
file hash too. A web release skips Next Gen and AR titles. An earlier valid generation is
fine during rollout if the reader has a playable title. The check makes up to 12 attempts,
normally ten seconds apart. A longer `Retry-After` uses the same total wait budget.
A game hash mismatch stops the check immediately. A missing key or a persistently unavailable
signed listing also blocks distribution. Ordinary PRs, local package checks and legacy apps
skip the live readiness request. Signing a native app package and signing its game catalogue
are separate steps. A signed Android bundle can still use the legacy catalogue.

Both modes need an absolute HTTPS `VITE_GAMES_URL`. A directory prefix is fine. Leave out
credentials, a query and a fragment. Local tests can use a loopback HTTP server.
Development and test builds can use an isolated host without a release key.

The public checks send the browser's Origin on cross-origin requests and verify the
response allows it. The Android and desktop apps use `https://localhost`, iOS uses
`capacitor://localhost` and the web build uses `https://robthewizzuk.github.io`.
The games publisher checks all three. The usual R2 wildcard covers them together.
For a response that varies by Origin, all readers must get identical bytes. Same-origin
hosting needs no CORS header.

## How signed mode works

1. On every push to `main`, `.github/workflows/games-r2.yml` builds the games (`scripts/build-games.mjs`).
   `manifest.json` lists each game with the full SHA-256 of its file.
2. `scripts/sign-catalogue.mjs` signs the exact text of `manifest.json` with the private key from the
   repo secret `CATALOGUE_SIGNING_KEY` (ECDSA P-256), and writes `catalogue.json`:
   `{ "v": 2, "data": "<manifest.json text>", "sig": "<base64 signature>" }`.
3. The workflow uploads the game files. The verifier checks that `PUBLIC_URL` matches the app's
   `VITE_GAMES_URL`, then downloads and verifies every listed game before replacing either catalogue.
   It spaces public GETs at least 125 ms apart, including checks for each Origin. The workflow publishes
   `catalogue.json`, then `manifest.json`, and confirms both live copies match the same build.
   It checks one game again through the public URL. R2 publisher credentials permit uploads.
   A separate signing key allows a signed reader to verify the catalogue.
4. The app (`src/remote.js`) has the matching public key built in (`VITE_CATALOGUE_KEY` in `.env`).
   It downloads `catalogue.json` and checks that:
   - the signature matches the public key (otherwise the catalogue is ignored and the saved one stays),
   - it isn't older than the catalogue it already has (so an old catalogue can't be replayed),
   - every game file it downloads has exactly the SHA-256 listed (otherwise that game is skipped).

If the host returns HTTP 429, the verifier pauses the whole queue. It resumes at up to two
requests per second for 16 requests, then up to four per second for the rest of the run.
It retries a rate-limited file up to four times, waiting at least 5, 10, 20 and 40 seconds.
Other transient errors get two retries. A longer `Retry-After` in seconds or as an HTTP date
takes precedence. If the delay would exceed the six-minute verification budget, the job fails.
A hash mismatch, missing CORS approval or different content across origins stops verification.
Any failure before promotion leaves the previous listing in place, even when the new files
have already been uploaded.

After a successful promotion, phones check for changes on startup, when returning to the
app and every five minutes while visible. The upload requests a 60-second cache lifetime,
but the CDN can serve a previous version for longer. Compare the live listing's `built` and
game hashes with the build output when investigating a rollout. A compatible new game file
can reach the phone without another app release.

To retry a failed rollout, start the games workflow from current `main`. The workflow runs
one publisher at a time, but a rerun of an older commit builds a new `built` timestamp
for its old files. The upload replaces the live listing unconditionally. The preflight
checks the pending listing's files and cannot determine commit order from a cached listing.

`manifest.json` is still uploaded unsigned for app builds made before signing, and for the API
Worker, which uses it to check game ids.

Both readers validate the whole listing before changing the feed or its offline copy. Malformed
updates leave the saved build time intact. A valid listing can require a newer kit or API for
one game. The reader skips that game or one with an unknown Pocket palette and keeps the
compatible ones. Game IDs use up to 64 lowercase letters, numbers and dashes to fit links
and the API. The template, builder, signer and readers exclude reserved names
such as `constructor`, which collide with keys in older save dictionaries.
When Web Crypto is available,
the reader checks cached code as well as downloads, using the full digest when provided and the
12-digit file hash for older unsigned listings. An unsigned digest only detects corruption.

The first card or a requested share link gets priority. The feed looks ahead by up to five
games, or one with Data Saver. Switching filters cancels downloads nobody else needs.
If two launch links overlap, the latest one wins. A shared game updated while downloading
keeps its place. After ten seconds the feed can open a fallback. If you start playing it,
the delayed link goes next. A preview keeps its own game code, save version and replay
identity across updates. A withdrawn game leaves the previews and My games. A round
already in progress can finish.

With a saved listing, a failed refresh or a wait over 800 ms gives the highest-ranked
cached game priority behind any launch link. A disconnected start finds files directly in
IndexedDB even if the index was lost. It verifies those files without requesting missing
games. Reconnecting starts an empty feed or refills it in place. If the first request
fails after the phone has reconnected, it gets one more try. A visible app also checks
every five minutes, so a missed connection event can still recover the launch link.
The reader checks each new listing by reading it back from storage before pruning
files. A failed read, a rejected write or a write that silently disappears leaves
the previous offline files intact.
Before saving a signed update, the reader checks for a newer verified copy from another
tab. A stalled game cache open or read gets 1.2 seconds online before streaming takes
over, or five seconds offline. An unavailable cache cannot claim a successful write.
Failed speculative requests can be retried on demand. A game that fails on demand is skipped
for 20 seconds or until a successful refresh, including the **Try again** action.

`node scripts/kit-test.mjs catalogue` checks publication retries, pacing and failure handling
with a simulated clock and host. `npm run catalogue-test` checks the signed reader end to end
with a throwaway key. On a 480 × 320 touch viewport it taps Play and reaches the next card
while the sixth download is still waiting.
It also checks rejection of swapped game files, edited or older catalogues, another key and calls
to other servers, plus recovery from damaged offline code. `node scripts/share-link.mjs` exercises
the legacy reader and feed with a local host.

## One-time setup (Rob)

Do these in this order. The workflow refuses to publish if the app has a key but the secret is missing.

1. Make the key pair, in a copy of the repo on your computer or in a GitHub Codespace:
   ```bash
   node scripts/sign-catalogue.mjs --new-key
   ```
   It saves the private key to `catalogue-signing-key.pem` (git ignores it) and prints a line like
   `VITE_CATALOGUE_KEY=MFkwEwYH...`.
2. On GitHub, go to **Settings → Secrets and variables → Actions → New repository secret**.
   Name it `CATALOGUE_SIGNING_KEY`, paste the whole `.pem` file, and save.
3. Keep a backup of the `.pem` file somewhere safe and offline, such as a password manager, then
   delete the file. Never commit it or paste it into chat.
4. Put the printed `VITE_CATALOGUE_KEY=...` line into `.env` and set `GS_CATALOGUE_MODE=signed`.
   Run `GS_RELEASE=1 npm run build` and inspect the mode and public key fingerprint in
   `dist/catalogue-mode.json`. Check that the live signed catalogue has passed verification
   before distributing the new reader.

Before step 4 the explicit legacy release publishes only `manifest.json`, even if the private
key is already present. A signed client would stay on its previous signed catalogue. Once signed, never
remove the key to restore a broken game. Publish a **newer signed listing** pointing to the last
compatible game file. Keep the previous files available during the rollout.

The signed reader stores the complete signed envelope and checks it again on offline startup.
Readers that only retained plaintext cannot supply that proof. Their first launch after upgrading,
or after changing the signing key, requires a connection to fetch a verified listing. Game save slots
live separately and remain on the phone.

## If the key leaks

Make a new pair (steps 1 to 4), then ship an app update with the new public key. Phones still on the
old app can't verify the new catalogue, so they keep their saved games until they update.
