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

## Phase 1E measured-scoring-v2 (draft; default OFF)

- Fresh normal reports selected by the exact server flag use measured-scoring-v2. Frozen measured-scoring-v1 and listening/historical reports retain their prior interpretation. The Phase 1D local harness remains a v1 evidence collector; replay tests consume its saved numeric values without audio processing.
- Spectral distance and reference-conformance tiers are unchanged. LRA and PLR have monotonic directional candidates: Q25 / Q10 / minimum, then LRA B, B/2, B/4 (B=max(min/2,min−0.5 IQR)) or PLR minimum−1.5/3/4.5 dB. These are engineering thresholds, not perceptual boundaries. Floating-point decoded sample peaks may exceed 0 dBFS and are not clamped.
- Supported adverse listening results are preserved. Measurement-alone scores are bounded to 85–93 for spectral and 79–93 for LRA/PLR. More adverse tiers require corresponding accepted weakness severity; supported 96 plus measured 93 may retain 96. A 96 disagreement is a ceiling, not a score entitlement. Unconfirmed adverse measurements retain perceptual uncertainty. Reference family is not a genre classification or artistic-quality verdict.
- Audit retains the evidence-reviewed listening contribution, historical reference-conformance result, directional candidate, authority, final contribution, actual change, confidence and corroboration; direct weighted parent changes hold other final children fixed. Reference release years are not mastering years. No changes to DSP, reference records, identity, encoding policy, provider calls, or weights.
- Numeric replay covers six exploratory Phase 1D controls and all 30 nested held-out references; not an authentic production packet/listening replay. Controlled production activation requires separate approval.


## Auralis expanded technical authority — draft, default OFF

- Both exact server flags are required: `YSS_AURALIS_MEASURED_SCORING=true` and `YSS_AURALIS_TECHNICAL_AUTHORITY=true`. Do not activate the latter until separately authorized controlled real-song validation confirms acceptable score availability (B2).
- Listening main-pass concerns are preserved in provenance with individual dispositions. Matching a detail weakness at metric level supports the direction of the assessment, not necessarily the same defect. An unconfirmed or potentially competing main-pass concern alone neither invalidates supported detail evidence nor changes its score. Independent source/lyric dependency and measured-versus-listening authority safeguards remain in place. Invalid main-findings input is explicitly recorded, and valid user-selected reference families are labelled in both report views.
- **Saved-report display correction:** the mobile Streaming Readiness tab now uses the same existing desktop Streaming Readiness calculation, replacing its separate 50/30/20 display formula. The summary card's estimated skip/completion proxy figures on evidence-calibrated reports now match the desktop calculation instead of using raw scores. These formerly inconsistent displayed figures can change when viewing a saved report, without rewriting its stored analysis, policy version, child scores, or desktop calculation. Missing dependencies are shown as unavailable rather than replaced with a synthetic score.
- Local spectral prominence remains diagnostic-only, linked only where saved-master EQ profile identity and geometry permit it. Broader queued and URL-path linkage is deferred.


### B2 corrective expanded technical authority v2 (draft, default OFF)

- Fresh normal expanded-authority runs write `auralis-technical-authority-v2` only when both existing server flags are literally true; v1 and measured-scoring-v2 reports keep their recorded policy. No new provider request or DSP/measurement formula, reference record, tier, score weight, or production configuration is introduced.
- The confirmed lane is unchanged: applicable uncertain weight at or above 25%, unresolved true conflict, or absent required composite dependency withholds the confirmed parent/headline score. A separate presentation lane can display an estimate when every required applicable input is a validated numeric contribution or consistent archived provisional tier, not on failed calls, conflicts, missing applicability or fabricated fallback scores. A true numeric zero is distinct from unavailable and N/A.
- Evidence collection asks for metric-specific positive evidence at professional tiers, located event-dependent findings, and only actual source/lyric dependencies. A valid empty main array does not validate original narrative prose; original listening context is independently disclosed as unreconciled context, and co-located strengths trigger potential-disagreement review rather than automated adverse scoring.
- Local spectrum and selected/alternate reference band comparisons are explicitly diagnostic. The upload selector sets the requested Rock or Country reference family for eligible measured Spectral Match, Dynamic Variety and Transient Punch independently of detected artistic genre; an unsupported automatic family remains unscored. Existing source identity and applicable measured-score gates remain intact.
- **Saved-report presentation release note:** existing evidence-policy reports with missing sub-scores now display “—” or “Detailed assessment unavailable” rather than invented sub-scores or filler commentary. The fallback rose chart is removed; unassessed wedges are not drawn as numeric failures, and a chart with no applicable scores is replaced by an unavailable explanation. These are display-only changes: saved scores, assessment statuses, policy versions, weights, and audit data are not rewritten.
- The four archived XLSX control transcriptions (including both Two Lonely Dogs versions, Just Me and You, and Pristine Master) preserve saved statuses and parent values. The B2 archive contains 9/12 confirmed parents; readiness/flow/lyrics estimates 84/84/82, with streaming 88, structural 85, commercial impact 84 explicitly provisional. The replay uses saved assessed rows and saved scorecard, not reconstructed provider evidence or audio. It does not establish corrected listening evidence availability or score differentiation on new analyses. A fresh, separately authorized controlled B2 validation is required before expanded authority activation.

### B2 retry correction — expanded technical authority v2 finalization (default OFF)

- Direct, queued, batch and unsupported-source completions share the actual measured-report finalizer. Fresh expanded v2 no longer returns before bound-worker factual narratives, selected-band/diagnostic shadow comparisons and final weighted-parent reconciliation. A completed fresh v2 audit records `technicalFinalization: COMPLETE_R1`; missing historical markers/facts remain NOT_CAPTURED. No saved report is re-finalized. Direct/queued local-spectrum observations require the existing linked profile and matching geometry; paths without an existing linked profile disclose unavailability rather than generate a substitute. Neither local nor shadow observations change scores, infer defect, or authorize EQ.
- Explicit reference family affects the three eligible measured metrics only. Detected genre, artistic narrative, streaming profile and loudness presentation remain independent. Previously saved v2 genre labels are not retroactively inferred or repaired.
- Call 3 now asks for independently located, confident audible observations and their consequences, distinguishing certainty of observation from artistic quality. The original CLEAR-only evidence gate remains unchanged. Report funnels additionally record received CLEAR/PROBABLE/UNCERTAIN/INVALID_OR_MISSING counts for fresh v2 findings; counts are diagnostic only. No confidence upgrade, forced positive evidence, new schema field sent to Gemini, new provider call or retry.
- Confirmed parent availability remains at the existing uncertainty threshold; no forced score or tier redistribution. Nominal measured-input shares use total applicable weights, not the surviving numeric subset; direct-parent change is unavailable when the confirmed parent is withheld.
- The actual Echo Nest scorecard and Streaming Readiness arithmetic now share a confirmed/provisional/unavailable report projection with Excel lineage. A provisional view uses only independently retained numeric contributions or validated consistent estimates; a missing/invalid dependency or unresolved conflict cannot create a confirmed score. The workbook states the report lane, selected source inputs, actual scorecard values and replay parity, and discloses withheld results without simulating missing inputs. Commercial Impact notes use the same display lane as the aggregate. Earlier saved v2 displays/exports can change to correct source-lineage and applicable-weight reporting, with no rewrite of saved scores or facts.
- Retry control `Two_Lonely_Dogs_MASTER7_YSS_Report(1).xlsx`: archived numeric inputs and reviewed status rows replay 19/34 confirmed judgments, 15/34 provisional, 6/12 confirmed parents; spectral 88, LRA 93, PLR 93. Provisional Streaming Readiness 87 (skip 13/completion 87), Sonic Soundprint 85, Structural Engagement 85, Commercial Impact 87; Country-profile Danceability 64, and actual export arithmetic parity MATCH. The test uses synthetic identity wrapping archived numbers, not audio, reconstructed provider claims, or a known original detection. The separate reference-independence test deliberately uses a synthetic Folk detection with Country reference. Archived confidence rejections cannot be recreated as specific raw confidence enums. M4 remains a controlled validation gate: no claim that the new prompt improves confidence coverage or differentiation until a separately approved real analysis.

### PR #151 independent review corrections (expanded authority remains OFF by default)

- Fresh v2 reports retain an explicitly selected artistic genre independently of the engineering reference family; without a manual artistic choice, the model-returned genre stays intact. Opening saved Locker reports does not reapply current upload genre controls, and does not rewrite stored genre or reference evidence.
- Locker headlines use the same report presentations as the summary, including labelled provisional values and a dash for unavailable results; the stored historical `compositionalDepth` headline field represents Structural Engagement. Average Production includes only supported report production values, with real zero included and provisional/unavailable/no-report values excluded. Recorded headline metrics remain visible if the detailed saved report was lost, but no synthetic critique is substituted.
- The existing score-derived mood-tag heuristic uses actual supported report inputs only; if a dependency is provisional, unavailable, inapplicable or missing, score-derived tags are omitted while genre, aesthetic and other descriptive suggestions remain. This is a display change, not a measurement or score change.
- The existing Locker remote-URL fallback completes fresh expanded reports before storing headline metrics, using the same unsupported-source finalizer without any synthetic upload identity or additional provider request.
- In Excel source lineage, an explicitly stored manual Danceability override now displays `MANUAL_OVERRIDE` rather than `SCORE_DERIVED_FLOW`, including on exports of earlier saved reports. This is a lineage-label correction only: the actual scorecard value, arithmetic, stored scores and audit evidence are not rewritten.
