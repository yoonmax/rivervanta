# Out-of-domain check on third-party reference media

Local-only run of the unmodified pipeline on the private reference screenshots and recordings (frames every 6 s). The media are not distributed; only aggregate counts are reported. These sources use proprietary card designs and layouts the recogniser was **not** built or trained for.

## Classical (template NCC)

| Source                                      | Frames | Controlled display found | Card regions | Merged regions | Identified (≥0.45) | Mean confidence of identified |
| ------------------------------------------- | ------ | ------------------------ | ------------ | -------------- | ------------------ | ----------------------------- |
| Screenshot A (replay, Omaha, four-colour)   | 1      | 0                        | 0            | 0              | 0                  | —                             |
| Screenshot B (replay, Hold'em, white cards) | 1      | 0                        | 8            | 1              | 0                  | —                             |
| Screenshot C (store artwork, 221×480)       | 1      | 0                        | 8            | 2              | 0                  | —                             |
| Recording 2 (1080×1920 live PLO4)           | 4      | 0                        | 12           | 5              | 0                  | —                             |
| Recording 3 (1080×1554 live tablet session) | 159    | 0                        | 0            | 0              | 0                  | —                             |
| Recording 1 (296×640 replays, facecam)      | 36     | 0                        | 0            | 2              | 0                  | —                             |

Hand-labelled screenshots (face-up cards visible to a human):

| Screenshot                                  | Labelled cards | Identified | Correct identifications | Distinct labelled cards recovered |
| ------------------------------------------- | -------------- | ---------- | ----------------------- | --------------------------------- |
| Screenshot A (replay, Omaha, four-colour)   | 9              | 0          | 0                       | 0/9                               |
| Screenshot B (replay, Hold'em, white cards) | 11             | 0          | 0                       | 0/11                              |

## Learned CNN

| Source                                      | Frames | Controlled display found | Card regions | Merged regions | Identified (≥0.45) | Mean confidence of identified |
| ------------------------------------------- | ------ | ------------------------ | ------------ | -------------- | ------------------ | ----------------------------- |
| Screenshot A (replay, Omaha, four-colour)   | 1      | 0                        | 0            | 0              | 0                  | —                             |
| Screenshot B (replay, Hold'em, white cards) | 1      | 0                        | 8            | 1              | 1                  | 0.54                          |
| Screenshot C (store artwork, 221×480)       | 1      | 0                        | 8            | 2              | 0                  | —                             |
| Recording 2 (1080×1920 live PLO4)           | 4      | 0                        | 12           | 5              | 0                  | —                             |
| Recording 3 (1080×1554 live tablet session) | 159    | 0                        | 0            | 0              | 0                  | —                             |
| Recording 1 (296×640 replays, facecam)      | 36     | 0                        | 0            | 2              | 0                  | —                             |

Hand-labelled screenshots (face-up cards visible to a human):

| Screenshot                                  | Labelled cards | Identified | Correct identifications | Distinct labelled cards recovered |
| ------------------------------------------- | -------------- | ---------- | ----------------------- | --------------------------------- |
| Screenshot A (replay, Omaha, four-colour)   | 9              | 0          | 0                       | 0/9                               |
| Screenshot B (replay, Hold'em, white cards) | 11             | 1          | 1                       | 1/11                              |

**Interpretation.** No incorrect card identity was reported on this footage: the recogniser declines rather than guesses outside its domain. No reference source contains the controlled display, so live analysis stays disabled and no table positions are inferred. Card-shaped regions are found mainly where cards have bright faces; four-colour decks with coloured faces and fanned hole cards are largely missed or merged. Any identifications on this footage should be treated as unreliable — this is the expected out-of-domain behaviour and the motivation for the roadmap's learned detector and third-party-design training data.
