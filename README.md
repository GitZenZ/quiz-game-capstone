# Quiz Game

Quiz Game is an IIT Patna capstone project with timed computer matches, live multiplayer rooms, and Rock–Paper–Scissors lifeline recovery.

## Run it locally

Use Node.js 22.12+ or Node.js 24 LTS, npm, and PostgreSQL. The app was developed with Node.js 25 and PostgreSQL 15. The local checkout uses a dedicated PostgreSQL cluster in the ignored `.local/postgres` directory on loopback port 55432. After a restart, start the cluster again from the project root with:

```sh
pg_ctl -D .local/postgres -l .local/postgres.log -o "-p 55432 -h 127.0.0.1 -c unix_socket_directories=" -w start
```

For a fresh checkout, create a PostgreSQL database and copy `.env.example` to `.env`, then set `DATABASE_URL` to your database connection string.

```sh
npm ci
npm run generate
npm run db:migrate
npm run db:seed
npm run dev
```

Open [Quiz Game in development](http://127.0.0.1:5173). To run the built app and API on a single port, run `npm run build` followed by `npm start`, then open [Quiz Game on port 3001](http://127.0.0.1:3001).

### Admin access

Open [Admin](http://127.0.0.1:3001/admin). If this checkout has a locally provisioned admin, its initial username and password are in the ignored, owner-readable `.env.admin` file. A clean checkout has no predefined login. To create your own account from a terminal, use a username of 3–40 letters, digits, dots, dashes or underscores and a password of at least 12 characters:

```zsh
read "QUIZ_ADMIN_USERNAME?Admin username: "
read -s "QUIZ_ADMIN_PASSWORD?Admin password: "
printf '\n'
QUIZ_ADMIN_USERNAME="$QUIZ_ADMIN_USERNAME" QUIZ_ADMIN_PASSWORD="$QUIZ_ADMIN_PASSWORD" npm run admin:create
unset QUIZ_ADMIN_USERNAME QUIZ_ADMIN_PASSWORD
```

The admin can manage categories, topics, drafts, and published questions, validate imports, view quarantined rows, and view room and audit activity. Select a destination topic and use the examples in [data/import-templates](data/import-templates/). Answer indexes start at 0. Imports support four-option MCQ and two-option True/False. Validation rejects malformed and duplicate questions. Publishing saves the valid rows and records the rejected rows and their reasons. Document extraction and AI question generation are deferred.

## Game rules

- Make a guest profile, select one category, and choose 10, 15, 20, 25, 30, 50, or a custom count from 1–100. A setup message flags a small question pool. The same deck uses all unique available questions before repeating any.
- The server controls 15-second rounds. The first answer locks, then the correct answer and its explanation are shown for three seconds. Correct answers earn 2 points. Wrong answers cost 0.25 points. Skips and timeouts earn zero.
- Each player gets 50:50, Skip, and Hint. You can use one lifeline per question. 50:50 applies to four-option questions. If all three are spent or you reach three wrong submitted answers (and every additional three), and another round remains, a shared recovery break lasts up to 20 seconds. Win to add one use of your chosen lifeline, retry once after a draw, or end your run. A loss, second draw, or expired recovery ends that player's run. The computer uses scheduled lifelines on rounds 5, 10, and 15. If 50:50 is unavailable on round 5, it waits for an eligible round.
- Multiplayer rooms use `IITP` codes, hold 2–50 players, and keep chat in the lobby. Lobby and completed room views expire after 30 minutes. A rematch opens a new lobby with the returning group and a fresh code.
- Refresh or reopen the game in the same browser to restore the guest session. Active rooms continue if a browser closes, and players can resume before the room finishes. Seven-day history retains personal scores and grants hosts access to participant results from their own rooms.

## Project layout

- `apps/web` is the React and Vite UI using Tailwind, shadcn-style components, Motion, Zustand, and TanStack Query.
- `apps/server` is the Express and Socket.IO modular monolith. PostgreSQL and Prisma store the question bank, guest sessions, game state, audit activity, and results.
- `packages/shared` contains TypeScript contracts, validation, scoring, and progression rules.
- `tests` contains Vitest and Chromium Playwright coverage.

## API and deployment

The versioned HTTP API is under `/api/v1`. Browser guest and admin sessions use HTTP-only cookies. A future native client can pass `transport: "bearer"` in its sign-in request and use the returned token in the `Authorization` header. The Socket.IO handshake accepts the guest token as `auth.token`. Games are scoped to the authenticated guest, and state events only send that guest's view.

| HTTP endpoint | Purpose |
| --- | --- |
| `GET /health`, `GET /categories` | Health and published category counts |
| `GET /auth/guest`, `POST /auth/guest` | Restore or create/update a guest |
| `POST /games`, `POST /games/join` | Start computer play, create a room, or join by code |
| `GET /games/current`, `GET /games/:id` | Restore game state |
| `POST /games/:id/actions` | Answers, lifelines, recovery, and room actions |
| `GET /games/history` | Personal history or host-authorized history filtered by `room` |
| `POST /auth/admin/login`, `GET /auth/admin/session`, `POST /auth/admin/logout` | Admin sessions |
| `/admin/overview`, `/admin/questions`, `/admin/categories`, `/admin/topics`, `/admin/imports` | Admin content and activity |

The real-time events are `game:current` on reconnect, `game:view` on updates, and `game:removed` when a lobby member is removed. HTTP actions return typed game views. See the shared package for payloads.

Run one server process per database. This keeps room scheduling and presence coordinated in a single process while it stores game checkpoints in PostgreSQL. For network deployment, set `PUBLIC_ORIGIN` to the HTTPS origin, proxy HTTP and WebSocket traffic to the server, and keep the database and application port private. No hosted services are required for local use.

For Neon deployments, set `DATABASE_URL` to the pooled connection for application traffic and `DATABASE_URL_UNPOOLED` to the direct connection for Prisma migrations.

## Verification

```sh
npm run build
TEST_DATABASE_URL=postgresql://USER:PASSWORD@127.0.0.1:55432/quiz_test npm test
npx playwright install chromium
TEST_DATABASE_URL=postgresql://USER:PASSWORD@127.0.0.1:55432/quiz_test npm run test:e2e
```

Create the dedicated local test database first. `npm test` uses it for the serverless room-sharing integration test. Playwright uses port 3002, applies migrations and seeds starter questions automatically. It exercises the real app and may add test profiles, questions, and results to that database.
