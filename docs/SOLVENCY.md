# Platform solvency (tip÷play aim)

Listening stays free while the platform’s **active tips ÷ qualified plays** meets an aim (default **1p per play**). That 1p is a **platform-wide target**, not a hard per-stream checkout price. When the commons is underwater, plays are gated with an **OR** rule so heavy tippers and sponsored media keep creating headroom for everyone else.

## Rules

1. **Platform deficit** `D = max(0, F·plays − tips)` over all qualified plays (no free buffer).
2. While `D = 0`, every listen is allowed.
3. While `D > 0`, a new listening session is allowed if **listener unlocked OR media unlocked**.
4. An entity is unlocked when its deficit is 0 after free allowances:
   - Listener: `max(0, F·max(0, plays_u − 1111) − tips_u)`
   - Media: same with **1111** free plays (music/default) or **111** (podcasts)
5. Tip to clear your personal deficit, or tip (including owner self-tip) onto a title to unlock free listens on that media.

In-flight sessions are not cut mid-track; only **new** `sessionId` values are checked.

## Free grants (marketing + grace)

| Grant | Default | Env |
|-------|---------|-----|
| Free listens per listener | 1111 | `SOLVENCY_FREE_LISTENER_PLAYS` |
| Free plays per media (non-podcast) | 1111 | `SOLVENCY_FREE_MEDIA_PLAYS` |
| Free plays per podcast media | 111 | `SOLVENCY_FREE_PODCAST_PLAYS` |
| Floor (pence per play) | 1 | `SOLVENCY_FLOOR_PENCE` |
| Enforcement | on | `SOLVENCY_ENFORCEMENT` (`false` / `0` to meter only) |
| Default creator hosting | 77 MB | `CREATOR_UPLOAD_QUOTA_MB` |
| Founding creator hosting | 2048 MB | `FOUNDING_UPLOAD_QUOTA_MB` |

## Podcast play qualification

Music keeps **30s OR 50%**. Podcasts / longform need  
`max(120s, 10% of duration)`, capped at episode length (so short episodes still qualify by finishing them).

## APIs

- `GET /api/users/me/solvency` — platform + user slices  
- `GET /api/users/me/solvency?mediaId=` — full OR-gate decision for that title  
- `GET /api/users/me/support-per-play` — existing report plus a `solvency` block  
- `POST /api/users/me/listening-history/track` — **402** + `code: SOLVENCY_LOCKED` when a new session is blocked

## Code

- `tuneable-backend/utils/solvencyPolicy.js` — pure math  
- `tuneable-backend/services/solvencyService.js` — tips/plays reads + decisions  
- Enforced in `listeningHistoryService.trackListeningSession`
