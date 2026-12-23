# Quiz Game with Lifeline Recovery and Score Tracking

Final implementation report · 2026-12-08  
Source revision `c775fb620e1ffdf2d75a278b11fbef18d524b75d`

The local application builds, passes its seven game-rule tests and all four Playwright scenarios, and connects to PostgreSQL. Fresh-database migration ordering and a brittle mobile overflow assertion were corrected during rerun. The last recorded Render deployment timed out during port detection. A successful public deployment remains unverified.

## Implemented features

### Player experience

Players can use a guest avatar profile or open email and Google sign-in inside the profile dialog. Day and night themes, keyboard focus restoration and optional reduced motion support desktop and mobile play. See [apps/web/src/features/profile.tsx](apps/web/src/features/profile.tsx).

### Quiz and scoring

Computer and multiplayer modes use server-controlled 15-second rounds and a three-second answer review. Correct answers earn 2 points, wrong answers deduct 0.25, and skips and timeouts score zero. See [packages/shared/src/index.ts](packages/shared/src/index.ts).

### Lifeline recovery

50:50 removes two choices from an eligible four-option question. Hint reveals a clue and Skip advances the round. After all three are spent, a Rock–Paper–Scissors win lets the player choose a lifeline and animates it back into its slot. One draw allows a retry. See [apps/web/src/features/game.tsx](apps/web/src/features/game.tsx).

### Multiplayer and history

Rooms support 2–50 players, lobby chat, host controls, reconnect and rematch. The server checkpoints game state in PostgreSQL and retains recent results for seven days. Hosts can inspect participant results for their rooms. See [apps/server/src/games.ts](apps/server/src/games.ts).

### Accounts and permissions

Neon Auth supports verified player identity and guest-profile linking. Returning players can access the linked profile. Administrative access uses a separate session. See [apps/server/src/auth.ts](apps/server/src/auth.ts).

### Question management

Admins manage questions, topics and categories, validate JSON, CSV and TXT imports, and review rejected rows. The floating Gemini assistant turns supplied notes into drafts for review before publication. See [apps/server/src/bank.ts](apps/server/src/bank.ts).

## Architecture

**Client.** React, Vite and TypeScript with Tailwind and shadcn-style components.

**Server.** Express exposes /api/v1. Socket.IO delivers player-specific room updates. A single server process coordinates active rooms.

**Storage.** Prisma and Neon PostgreSQL persist questions, profiles, game checkpoints, audit records and results.

**Shared.** The TypeScript workspace shares validation, contracts and game rules. The versioned API supports a future mobile client.

## Verification

**Production build and typecheck — passed.** npm run build completed. Vite issued a size warning for the 682.67 kB main JavaScript bundle before gzip.

**Unit tests — passed.** npm test passed all seven cases covering scoring, difficulty progression, deck reuse, timing, lifelines, recovery and computer responses.

**Local database health — passed.** GET /api/v1/health on the local server returned HTTP 200 with {"status":"ok"}.

**Browser interaction checks — previously verified.** Local Chrome checks confirmed profile sign-in, the admin AI launcher and its generation form, Escape dismissal, focus restoration and reduced-motion behavior at mobile and desktop widths.

**Playwright regression suite — passed.** Re-run on an isolated local PostgreSQL database passed all four scenarios in tests/browser.spec.ts: mobile play, two-browser reconnection and rematch, admin imports, and room capacity with 50 socket clients.

**Managed services end to end — partially verified.** The Google sign-in handoff and unsigned account-link rejection were checked locally. Completed Google consent, email delivery and reset, and live Gemini draft generation on the public service remain unverified.

## Deployment

**Target.** Render Free Web Service with existing Neon PostgreSQL

**Last observed status.** failed port detection

**Evidence.** Render built the app and found no pending database migrations. The process listened on localhost:3001 and the public port scan timed out.

**Local change.** The ignored local .env now sets HOST=0.0.0.0. Render environment settings are independent.

**Release check.** Set HOST=0.0.0.0 on Render, use the platform PORT, set PUBLIC_ORIGIN and configure the trusted Neon origin for the public URL. Redeploy and confirm /api/v1/health before testing two-player play and authentication.
