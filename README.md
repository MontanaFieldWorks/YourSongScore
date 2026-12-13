<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/9939c8db-0ba4-414a-9180-fbfb7ecedff6

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Auralis measured scoring v1 — draft validation / future release notes

- Default OFF. Only the server's exact `YSS_AURALIS_MEASURED_SCORING=true` enables the new policy for fresh normal reports. Do not enable on production before separate approval. Existing A2 and historical policies are unchanged.
- Measured authority covers Spectral Match, Dynamic Variety and Transient Punch (PLR). When unavailable, retain the already evidence-reviewed listening contribution and its supported/provisional status, not the original raw tier if it was adjusted. The new policy's former LRA variety cap remains diagnostic; no legacy cap is reintroduced by fallback.
- Encoding disclosure is informational, not a score adjustment. Bitrate is estimated from encoded bytes and decoded duration (including metadata); flag values outside the family's observed estimated bitrate range and below 200 kbps. Flag a rate below 44.1 kHz when observed in two validated consecutive MP3 frame headers. Full-file MP3 source sample rate is still unverified, including for references; decoded PCM rate is not the source rate.
- N2: existing MP3 packet and identity gates require the current `sourceFormat === "UNVERIFIED"` lineage contract. A future verified MP3 source-format adapter requires explicit compatibility review, not automatic relaxation of this gate.
- N4: MP3 eligibility retains the same two consecutive Layer III frame checks and 4 KiB search window after an optional ID3v2 tag. Large non-ID3 leading data, malformed/free-format frames or an unsupported format can cause a labelled listening fallback. The header check is not whole-file validation.
- N6: Energy and Skip Risk displays no longer use direct LUFS inputs under measured-scoring-v1, so these displays can differ from earlier reports. Loudness remains informational in measured scoring. Earlier report policies retain their original display logic.
