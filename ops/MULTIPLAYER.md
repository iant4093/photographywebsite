# Museum multiplayer (Cloudflare Worker + Durable Object)

The 3D gallery's shared room runs on Cloudflare, not AWS. The AWS release still
ships the site; a separate job in the same workflow uploads the Worker. This
runbook covers the architecture, limits, local development, the deploy path,
rollback, observability, failure modes, and the one-time owner setup.

Nothing here has been deployed yet. The `multiplayer-deploy` job is skipped
until the repository variable `VITE_MULTIPLAYER_URL` is set (step 8 of
[Owner setup](#owner-setup)).

## Architecture

```text
browser (site origin)                    Cloudflare
  wss://<room host>/room  ───────────►  Worker `ian-photography-museum`
                                          GET /health  → JSON identity
                                          GET /room    → Origin allowlist,
                                                         hashed client address,
                                                         forward to ↓
                                        Durable Objects `MuseumRoom`
                                          rooms: idFromName("main"), "main-2" … "main-4"
                                          (`/room?room=N`), each a WebSocket
                                          Hibernation API adapter
                                          (multiplayer/src/museumRoomObject.js)
                                              │            │ usage reports
                                              ▼            ▼
                                          room core    ledger: idFromName("budget")
                                          (src/multiplayer/room.js)   (multiplayer/src/budget.js)
```

- `multiplayer/src/worker.js` is the entry. It wires the platform-neutral
  room core into the Durable Object class and the router.
- `multiplayer/src/router.js` handles HTTP:
  - `GET`/`HEAD /health` returns `{ok, service, protocol, release, artifact}`
    with `no-store` and hardened headers. `release` and `artifact` are the
    commit SHA and artifact digest that CI injects at deploy time
    (`development` locally).
  - `GET /room` requires `Upgrade: websocket` (otherwise 426) and an `Origin`
    exactly in `ALLOWED_ORIGINS` (otherwise 403). Allowed origins are HTTPS, or
    HTTP on loopback only; wildcards, `null`, and paths are dropped.
  - The client address (`CF-Connecting-IP`) becomes a truncated SHA-256. For
    IPv6 the hash covers the /64 prefix, because one home or phone gets a whole
    /64 and can change address within it at will. Only that hash reaches the
    Durable Object: the router strips the address headers (`CF-Connecting-IP`,
    `True-Client-IP`, `X-Forwarded-For`, `X-Real-IP`) and overwrites any value
    a client sends in the internal header. See
    [Address tags](#address-tags) for what is kept.
  - Every other path returns 404, and other methods return 405.
- `multiplayer/src/museumRoomObject.js` adapts the WebSocket Hibernation API
  to the room core:
  - `fetch` checks the caps, then calls `acceptWebSocket(server, [addressTag])`
    and `room.connect(peer)`, and arms the sweep alarm.
  - `webSocketMessage` drops binary frames (1003) and frames larger than
    `MAX_MESSAGE_BYTES` (1009), then passes the text to `room.receive`.
  - `webSocketClose` and `webSocketError` call `room.disconnect`.
  - `alarm` calls `room.sweep(now)` and re-arms at the returned deadline.
  - The room core's `persist(peer, snapshot)` hook stores
    `{v, tag, room: snapshot}` with `serializeAttachment` (kept under 2 KiB).
    When the object wakes after eviction, the constructor calls
    `room.restore(peer, snapshot)` for every open socket. A visitor that
    hibernated before its `hello` gets a fresh hello window. A socket whose
    state cannot be restored is closed with 1011.
- There are up to four rooms (`LIMITS.maxRooms`, lowered with `MAX_ROOMS`).
  Room 1 keeps the original name `main`; rooms 2–4 are `main-2` … `main-4`.
  See [Rooms](#rooms).
- One more `MuseumRoom` instance, named `budget`, hosts no visitors. It keeps
  the account-wide daily ledger for the [budget guard](#daily-budget-guard).
  It reuses the class (rooms reach it with an internal `POST
  /internal/budget` that the router never forwards), so no new class,
  binding or migration is needed.
- A second `MuseumRoom` instance that hosts no visitors, named `status`, is the
  status desk behind "Live status" on the admin dashboard
  (`multiplayer/src/statusDesk.js`). The onion server keeps one connection to
  `/status/server` and reports every five minutes or when asked. The dashboard
  reads it at `/status` after signing in with a Cognito ID token that must be
  an administrator's, with two-factor sign-in. Its use, about a
  hundred requests a day, comes out of the reserve below, not the ledger.
  The gallery's own row opens `/room` from the administrator's browser and
  sends one `ping` without a `hello`. The room answers with its head count and
  tells no visitor.

### Limits and close codes

| Limit | Value | Enforced by |
|---|---|---|
| Visitors (welcomed) | 12 (`maxVisitors`) | room core: `{type:"full"}` then close **4001** |
| Open sockets | visitors + 4 headroom (16) | adapter: accept, send `{type:"full", rooms}`, then close **4001** `full` |
| Sockets per client address | 12 in total across all rooms (`MAX_CONNECTIONS_PER_ADDRESS`) | adapter: close **4029** `too many connections`; the client treats it like a full room and retries every 15 s. See [Abuse protection](#abuse-protection) |
| Daily share per address | 25,000 billed requests (25% of the free day; `ADDRESS_DAILY_REQUESTS`) | ledger + rooms: `{type:"resting", until, reason:"address"}` then close **4014**; the router remembers and refuses that address itself |
| Protocol version | current and previous `PROTOCOL_VERSION` | room core: `{type:"incompatible"}` then close **4002** |
| Message size | `MAX_MESSAGE_BYTES` (2048) | adapter: close **1009**; room core also rejects |
| Binary frames | none | adapter: close **1003** |
| Rate | 18 msg/s, burst 30 | room core: `error`, then close **4008** after 40 dropped messages within 10 s; each such close charges the address 250 requests |
| Hello timeout / idle | 10 s / 30 s (`TIMING`) | room core `sweep`, driven by the Durable Object alarm (4003 / 4000) |
| Rooms | 4 (`LIMITS.maxRooms`, `MAX_ROOMS`) | router: `?room=` outside 1..N gets **400** |
| Daily free allowance | 95% of each Workers Free limit | ledger + rooms: `{type:"resting", until}` then close **4013**; router refuses with the same while it remembers |
| Durable Object call failed | — | router: close **1013** (try again later); an over-limit error rests the isolate until 00:00 UTC |

Environment variables can lower `MAX_VISITORS`, `IDLE_TIMEOUT_MS`,
`MAX_CONNECTIONS_PER_ADDRESS`, `MAX_ROOMS` and the `BUDGET_*` allowances, but
cannot raise them above the protocol's own values or the 95% budget. The
headroom sockets let the room core send its own `full` message and let a
reconnecting visitor replace its stale socket.

### Rooms

A room holds 12 visitors. When it is full, the client opens the next one, up
to four (48 visitors), so the router does not need a directory.

- The client connects to `/room` (room 1). A `full` message (close 4001) now
  carries `rooms: N`. The client then tries `/room?room=2`, then 3, and so on,
  after a short jittered pause. Everyone fills the lowest room with space, so
  friends who arrive together tend to land together.
- A [join link](#join-links) names a room. The client tries that room first,
  then 1, 2, … in order.
- When every room is full, the client says "Gallery is full — exploring
  alone". It walks the rooms again after 15 s, then 30 s, 60 s, and every
  2 minutes after that. It does not change the badge on each attempt.
- After a drop, the client tries its last room first, so its resume token
  keeps its identity.
- The router accepts only `room=1`…`MAX_ROOMS` (default 4), written without
  leading zeros. Anything else gets 400 before any Durable Object is woken.
- A per-address refusal (4029) does not walk to another room. That limit
  exists to keep one household from taking a whole room.

**Why the client walks the rooms instead of asking a directory Durable Object.**
A directory would cost a second Durable Object request on every join. It
would also need every room to report every join and leave to it. Its counts
could drift from the rooms' real counts after an eviction or a lost report.
The rooms themselves are always right about whether they are full. Walking
costs one extra upgrade (a Worker request and a Durable Object request) for
each full room skipped, and only when rooms are full. The budget guard
already needs one shared counter object, the ledger, and the ledger is
written only every thousand or so messages. With a directory, it would be
consulted on every join.

The badge shows "· Room N" only past room 1, so friends can tell why they
missed each other. A join link always carries the room.

### Daily budget guard

The Worker runs on the **Workers Free** plan, which never bills: past a daily
limit Cloudflare refuses requests until 00:00 UTC. The guard stops first and
tells visitors why, so they get a clean "resting" message instead of broken
sockets.

**Free daily limits** (per account, reset at 00:00 UTC). I checked these
against
[Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/),
[Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/)
and [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
on 3 December 2026:

| Metric | Free per day | Guard rests at (95%) | What counts here |
|---|---|---|---|
| Workers requests | 100,000 | 95,000 | Every `/room` upgrade and every `/health`. Past the limit the Worker returns error 1027. |
| Durable Object requests | 100,000 | 95,000 | Each upgrade, each alarm, each ledger report, and each incoming WebSocket message at **20:1**. Outgoing messages and protocol pings are free. |
| Durable Object duration | 13,000 GB-s | 12,350 GB-s | 128 MB while handling an event. An object that could hibernate is not billed while idle, so a room bills only for handling messages. |
| SQLite rows read | 5,000,000 | 4,750,000 | `getAlarm`, the ledger loading itself after a wake |
| SQLite rows written | 100,000 | 95,000 | Each `setAlarm` / `deleteAlarm` and each ledger `put` (a delete counts as a write) |
| Stored data | 5 GB total | — | One small ledger row |

How it works (`multiplayer/src/budget.js` and the adapter):

- Each room keeps an in-memory meter:
  - an upgrade costs 1 Worker request and 1 Durable Object request;
  - each message costs 1/20 of a request;
  - each alarm costs 1 request;
  - each event is charged `min(25 ms, time since the previous event)` of
    128 MB. Cloudflare's own example assumes 10 ms per message, so this
    errs high. It also means a busy room is charged its whole wall time;
  - each `getAlarm`, `setAlarm` and `deleteAlarm` counts as a row read or
    written.
- **Cheap writes.** Rooms never write usage themselves. A room reports its
  meter to the ledger every 50 billed requests (about 1,000 messages) or
  every 60 s, whichever comes first. It also reports when the room empties,
  and before it admits a visitor if it has not heard from the ledger for a
  minute. The ledger writes one row per report and counts that report as a
  request, an event, and a row write. With the default budget, that is
  about two reports a minute from a busy room.
- At a tiny test budget, rooms report more often: about every 1/50 of the
  allowance.
- The ledger adds the reports up for the current UTC day. The window is
  `floor(now / BUDGET_WINDOW_MS)`, and the default window is exactly one
  UTC day. Once any metric reaches its limit, the ledger answers with
  `restingUntil` set to the next midnight.
- **Resting.** A room told it is resting sends every visitor
  `{type:"resting", until}`, then closes them with **4013**. Until that
  time it refuses upgrades the same way, and adds the header
  `x-museum-resting-until`. Other rooms learn about the rest at their next
  report: within a minute while busy, or before they admit anyone after a
  quiet minute.
- **The router refuses cheaply.** The router cannot read Durable Object
  storage without making a request. So it remembers the resting time it
  saw in that header, separately in each isolate. Until then, that isolate
  answers `/room` itself (accept, send `resting`, close 4013), which costs a
  Worker request and no Durable Object request. Each isolate learns this
  from one refused upgrade.
- **The free limit was hit anyway** (for example, health checks or scanners
  the guard cannot see). If a Durable Object call throws an error that looks
  like a daily-limit error, the router rests that isolate until 00:00 UTC.
  For any other failure it sends close **1013**. If the Worker itself is
  past its limit, browsers see a failed handshake (1006). The client then
  backs off: 0.5 s, 1 s, 2 s, … up to **5 minutes**, with jitter. Only a
  connection that stayed up 20 s resets the backoff, so a room that accepts
  connections and then drops them is not hammered.
- **Fail open.** If the ledger cannot be reached, a room keeps going and
  reports the same usage next time. The plan cannot bill, so the worst
  outcome is Cloudflare's own refusal, which the client also handles.
- **Overshoot bound.** Each room may hold up to 50 unreported requests, plus
  up to a minute of traffic. Four busy rooms are under 1,000 requests from
  the 5,000 kept in reserve. The reserve is smaller than it was at 85%, so the
  margin left for traffic the guard cannot see (health checks, scanners,
  refused upgrades) is about 4,000 requests.

Test knobs (env vars can only lower the allowance): `BUDGET_REQUESTS`,
`BUDGET_WORKER_REQUESTS`, `BUDGET_GB_SECONDS`, `BUDGET_ROWS_READ`,
`BUDGET_ROWS_WRITTEN`, and `BUDGET_WINDOW_MS` (10 s to one day). For example,
the load test's `budget` scenario uses `--var BUDGET_REQUESTS:220 --var
BUDGET_WINDOW_MS:180000`.

### When the shared room goes away

The cause can be resting, every room full, an outage, or Cloudflare's own
limit. Whatever it is, the visit carries on exactly as it was:

- **The player is not moved.** Position, album wing, emote, crouch and bench
  seat all live in the page, not in the room.
- **A wheelchair they ride stays theirs.** The client keeps its grant, and
  any claim still pending is granted on the spot. On rejoin it claims the
  same chair again, and the new room grants it.
- **Everyone else fades out.** Each remote visitor shrinks away over
  700 ms with a faint ring at their feet. The faded body stops colliding at
  once. Visitors whose messages stop arriving (12 s of silence) fade the same
  way.
- **Chairs others rode stay where they were last seen.** The client parks
  each one locally at its rider's last pose. As the rider fades, the parked
  chair appears in their place. Neither a ghost rider nor an empty ridden
  chair is left behind. The local park uses a version that loses to the
  room's own chair news after a rejoin. Chairs that were parked already stay
  parked.
- **The badge says why:**
  - "Shared gallery is resting — exploring alone", and the pause menu says
    until what local time;
  - "Shared gallery unavailable — exploring alone";
  - "Gallery is full — exploring alone".
- **Rejoining is seamless.** A resting client stores the time it may retry
  in `localStorage` (`museum-room-resting-until`). It waits until then, plus
  0–2 minutes of jitter, using one long timer. A reload during the rest does
  not even open a socket. A reload the next day connects normally. On
  rejoin, the client sends its pose and seat again, and the visitors the
  room shows fade in rather than pop.

### Address tags

The per-address limits need a tag that stays the same for one UTC day, in
every room and across evictions, but says nothing about the IP:

```text
router:  hash = first 64 bits of SHA-256(IPv4 address, or IPv6 /64 prefix)   (never stored)
ledger:  day key = 32 random bytes, created with the day's first report,
         deleted by the ledger's alarm when the day ends
room:    tag = first 20 bits of HMAC-SHA-256(day key, hash)
```

- Rooms get the day key back with each ledger report and keep it in memory.
  Socket tags (in hibernation attachments) and the ledger's per-tag counts
  hold only the 20-bit tag.
- **Unlinkable by construction.** 20 bits make about a million buckets, and
  each holds roughly 4,000 IPv4 addresses (2^32 / 2^20). So even someone with
  all of storage and that day's key cannot get an address back from a tag.
  They could only test whether a known address was among the ~4,000 sharing a
  tag that day. After midnight the key is gone, and so is that test.
- **Collisions.** Two unrelated networks share a tag, and so share one cap,
  with chance about (networks that day) ÷ 2^20: about 0.1% for any one
  network on a day with 1,000 of them. With the caps now sized for a whole
  café behind one address (25,000 requests, 12 sockets), two households
  sharing a tag still fit easily, so a collision costs nothing in practice.
  Widening the tag would shrink the ~4,000-address crowd each tag hides in.
- If a room cannot reach the ledger, it falls back to a key that lives only
  in its own memory, as before. Limits then count per room until the ledger
  answers.
- The router keeps a small per-isolate, in-memory note of hashes over their
  share (at most 1,000, until their reset time) so it can refuse them without
  waking a Durable Object.
- The privacy page (`src/pages/Privacy.jsx`, "Shared 3D gallery") says this
  in plain words. Keep the two in step.

### Abuse protection

Without limits, one network could open 6 sockets in each of 4 rooms at
20 msg/s each, spend the free day in a few hours, and send everyone solo.
The limits must also never cut off real people, including many strangers
behind one public address: a café, a school, or a phone carrier's
carrier-grade NAT. Now:

- **Daily share per address: 25% of the free day (25,000 billed requests).**
  - Rooms charge each upgrade (1 request) and each message (1/20) to the
    sender's tag, and report per-tag totals with their usage. The ledger
    keeps the day's per-tag counts in its one row, at most 3,000 tags (the
    smallest go first).
  - Over the share, the ledger lists the tag. Rooms then:
    - refuse it with `{type:"resting", until, reason:"address"}` and close
      **4014**, with the header `x-museum-limited-until` so the router
      refuses it itself from then on;
    - close its open sockets with the same message at their next report.
  - The client shows "Shared visits paused for your network — exploring
    alone" with the reset time. It remembers the time in `localStorage` like
    a rest, and retries just after it with jitter, so there is no retry storm.
  - **Why 25%.** The cost to set it against comes from the load test. An
    active walker with company sends 4.8 msg/s, about 865 billed requests an
    hour. A visitor alone in the room costs almost nothing (see
    [Alone in the room](#alone-in-the-room)). So 25,000 is:
    - one player walking nonstop for 24 hours (20,800);
    - a household of four all walking actively for 7 hours (the bar was 4);
    - a café of twelve, a full room, all walking nonstop for 2.4 hours, or
      over 4 hours at a realistic mix of walking and looking (about
      2.7 msg/s each). Standing and looking (0.55 msg/s) lasts 20 hours.
  - A script flooding 12 sockets at the 18/s cap spends its share in about
    40 minutes. It takes four such networks to use up the 95,000-request day,
    and the global guard bounds everything regardless.
  - At 20% (the suggestion), one player walking nonstop all day would just
    miss, and a café session would be 20% shorter; 25% keeps every case
    above clear.
- **Connections per address: 12 in total, across rooms** (it was 6 per room,
  then 6 in total). Twelve is a whole room, so a room full of strangers
  behind one address still fits.
  - A room refuses a socket (4029) when this address's sockets in this room
    plus its sockets in the other rooms, as the ledger last heard, reach 12.
  - A room that accepts a second socket for an address reports to the ledger
    at once (one extra Durable Object request), so the other rooms see it
    straight away.
  - Sockets that slip in at the same moment in other rooms are closed (4029,
    newest first) at their room's next report, within a minute.
  - This matters even with the daily share, because quiet sockets cost
    almost nothing: without a cross-room cap, one address could hold every
    seat in every room all day. With it, a squatter holds at most one room's
    worth; the others stay open.
  - The live counts are kept in the ledger's memory only. After an eviction
    the rooms' next reports rebuild them.
- **Per-connection rate: 18 msg/s, burst 30** (was 20 and 40).
  - The most a real client sends is a pose every 66 ms while steering a chair
    (15/s), plus a ping and the odd emote or chair message: about 17/s.
  - A client still flooding after 40 dropped messages within 10 s is closed
    (**4008**). Each such close charges its address 250 extra requests, so a
    script that keeps reconnecting to flood reaches its share within minutes.
- **What this cannot bound.**
  - **Workers requests.** Every refused upgrade is still a Worker request,
    and an address over its share can keep sending them. The guard cannot
    see these, and a flood of them can exhaust the 100,000 Workers requests,
    after which Cloudflare answers 1027 and everyone explores alone until
    00:00 UTC. The load test's flooding script made about 300 refused
    attempts a second; at that pace one address burns the Workers day in
    about 5 minutes. Stopping that takes a Cloudflare rate-limiting rule,
    which needs the room on a custom domain in a Cloudflare zone (see
    [Optional custom domain](#optional-custom-domain)); `workers.dev` has
    none.
  - **Many addresses at once.** See below.

#### Distributed attacks, and Turnstile (considered and rejected)

Many addresses (a botnet) each stay under their own share. The global
budget guard still bounds the damage, and nothing is ever billed. At worst
the free day is used up early: everyone explores alone, with a clear
"resting" badge, until 00:00 UTC. The site, photos and solo gallery are
unaffected. That is the accepted worst case.

**The owner considered a Cloudflare Turnstile gate and rejected it** because
it hurts the experience: a challenge before every shared visit, and again on
reconnects, for real visitors, to stop attacks that already cannot cost
anything. It would also not stop a determined botnet. The notes below stay
for reference, in case that ever changes. What it would take:

1. **Site key.** The frontend already has `VITE_TURNSTILE_SITE_KEY`. The
   gallery would render an invisible widget before connecting and send the
   token as `?ts=<token>` on the room URL. WebSocket upgrades from a browser
   cannot carry custom headers.
2. **Secret key.**
   - Store the Turnstile secret in Parameter Store, for example
     `/ian-photography/multiplayer/turnstile-secret`, beside the deploy token.
   - Let `MultiplayerDeployRole` read it.
   - Have `multiplayer_release.py deploy` pass it to Wrangler as a Worker
     secret (`wrangler secret put` through stdin, or
     `wrangler deploy --secrets-file` with a temporary file outside the
     repository), never on a command line.
   - Add it to the preflight's `--check-multiplayer-token`.
3. **Router.** Before forwarding, `POST` the token to
   `https://challenges.cloudflare.com/turnstile/v0/siteverify` with the
   secret and `remoteip`. Refuse with a new close code (for example 4015)
   unless `success` and the hostname match. That check is a subrequest on
   every upgrade.
4. **Reconnects.** Tokens are single-use and expire after 300 s, but a visit
   reconnects many times (drops, room walking, resting).
   - Either fetch a new token before every reconnect, which means an
     invisible challenge each time;
   - or have the room issue its own short-lived signed reconnect ticket
     (HMAC with a Worker secret, bound to the visitor id and address tag,
     valid for about 10 minutes) with the welcome, and accept that ticket
     instead of a Turnstile token.
   - The ticket is simpler for users and costs nothing extra on the server.
5. **Privacy text.** The privacy page already lists Turnstile for forms. Add
   the shared gallery to the places it loads, and say the challenge runs
   before visiting together.
6. **Tests.** Mock `siteverify` in `router.test.js`. Turnstile's always-pass
   test keys let the browser checks and the load test keep working.

### Cheats

Positions, poses, emotes and seats are reported by each client. The room has
no wall geometry. So a modified client can still put its own avatar where it
likes, within the limits below. What the room enforces about what a client
can make **other players** see (`src/multiplayer/room.js`,
`src/multiplayer/protocol.js`):

- **Movement.** Within one world, a pose that moved further than the game
  allows is clamped toward its claim.
  - The allowance is 7 m/s on foot (5.3 m/s sprint plus 1 m/s of body
    separation; griddy and jumps are slower) and 17.5 m/s in a chair (16 m/s
    boost plus separation), plus 1.5 m of slack.
  - It is budgeted against the sender's own stamps, so a bunch of late
    packets is not penalised. While poses keep coming, at most 0.5 s of
    unused allowance can be spent at once. After a silence (a visitor alone
    in the room sends nothing), the whole silence's worth is allowed. That is
    no more than they could have walked meanwhile, and stamps cannot run
    ahead of the room.
  - A teleport therefore shows as a glide at top speed, and a speed hack as
    top speed.
  - Earlier samples riding along (`history`) that don't fit the same budget
    are dropped.
  - Legitimate jumps are allowed once:
    - entering a world;
    - a portal arrival, which must change world (an "arrival" within the
      same world is just a move);
    - a (re)connect;
    - the next 2.5 s after any of these, which covers join-link placement
      in an album.
  - Sitting down, standing up and boarding fit within the slack.
- **Timestamps.**
  - A stamp more than 1 s ahead of the room clock, or older than 2 s, is
    replaced with the room's time (as before).
  - A stamp before the previous one is moved after it, so nobody can make
    others replay old positions.
  - Passage start times and emote start times are bounded too: no later
    than now (passages) or now plus 1 s (emotes), and at most 5 s and 1 hour
    old respectively.
- **Chairs.**
  - The room grants each chair to one rider. A visitor rides at most one:
    claiming another parks the first.
  - A pose's chair is stripped unless the room granted it.
  - Parks are pinned within 6 m of the rider.
  - Claims on made-up chair ids can no longer fill a world's four-entry
    table and lock real chairs out. A new claim forgets the chair that
    nobody rides and that changed longest ago.
- **Benches.** Two visitors cannot hold the same bench seat. Whoever sat
  first keeps it, and a later sitter's `seat` is dropped (they show standing
  there).
- **Emotes.** The ids are a fixed list, durations are the client's own, and
  start times are bounded as above. The rate limit covers spam.
- **Join links.**
  - A join link now carries an invite code, not a visitor id. The room gives
    the code only to its holder, in the welcome, and finds the visitor by
    code.
  - Visitor ids are visible to everyone in the same world (every relayed
    pose, leave and chair message carries one), so following by id would
    let anyone track where someone went. Following by code means only
    people you gave the link to can find you.
  - The code is 12 random base-36 characters (62 bits), so it cannot be
    guessed.
- **Payloads.**
  - Messages are at most 2,048 bytes.
  - Every field is matched against a pattern and clamped:
    - spaces are up to 128 printable characters;
    - layouts are up to 24 characters;
    - painting ids are up to 128 characters;
    - avatars and chairs match fixed patterns;
    - history holds at most 2 entries.
  - A room keeps at most 64 worlds.
  - Unknown painting ids and avatars fall back harmlessly on other clients.
  - Space and layout cannot be verified: a client can claim any world. It
    then only meets people who built that same world.

**Not enforced:**

- Where in a world a client stands. It can walk through walls or stand
  inside furniture, at walking speed. Other clients already hide a remote
  body whose reported position is not walkable for them, and hold a rider at
  the last clear spot (`advanceMuseumVisitorDisplay`), so a wall-walker
  disappears rather than showing inside a wall.
- Where it arrives after a portal.
- What its own screen shows.
- Whether a "passage" really followed a painting.

### Alone in the room

**Why connect at all when alone?** The owner asked whether the room should
only "start" once two people are on. A visitor alone still needs a
connection, because something has to tell them the moment a friend arrives.
The room cannot reach a browser that is not connected, and polling for
company would cost more than a quiet open socket. So the lone visitor
connects, and then costs (almost) nothing:

- **Quiet when alone in the whole room.** The welcome, every pong, and a
  `presence` message carry the room's head count. When it is 1, the client
  goes quiet, after its opening clock sync:
  - **No poses and no heartbeats.** It keeps its newest pose in memory and
    tells the room only a world change, a seat or a chair, which claims need
    in order to be granted.
  - **No pings, only a keep-alive.** One `{"type":"alive"}` every 60 s
    (`TIMING.quietAliveMs`). The hosted room answers it by WebSocket
    auto-response (`setWebSocketAutoResponse`), so the Durable Object stays
    hibernated. The client counts a link dead after 150 s of silence.
    - Why keep one at all: a WebSocket close is not always delivered (a
      laptop lid, a lost Wi-Fi, a half-open TCP connection). Without
      keep-alives the client would never notice it should reconnect, and the
      room could not tell a quiet visitor from a dead socket. Once a minute
      is the cheapest way to keep both honest.
  - **Long sweep.** While one visitor is in the room, the sweep waits
    `TIMING.loneIdleTimeoutMs` (10 minutes) before dropping a silent one. It
    counts the auto-answered keep-alives by their timestamps
    (`getWebSocketAutoResponseTimestamp`). With two or more visitors the
    usual 30 s applies again.
- **Waking.** The room sends `presence` to every connected visitor whenever
  the head count changes (outgoing messages are free). A quiet client that
  hears someone arrive at once sends its current pose and syncs its clock
  again with a burst of pings. The discovery heartbeat for two or more
  visitors in the room is unchanged.
- **Join links to a quiet friend.** The room may only have where the friend
  stood minutes ago.
  - If its newest pose is older than 3 s, the welcome answers with that
    position marked `fresh: false`.
  - The friend's next pose, which the presence update brings within a round
    trip, goes on to the joiner as `followed`.
  - The joiner waits up to 1.5 s for it, then falls back to the stale one.
  - After a silence the room accepts the movement the friend could have
    made meanwhile, at top speed, so this pose is not clamped (see
    [Cheats](#cheats)).
- **Measured** (load test `lone`, `wrangler dev`):
  - A visitor walking alone for 130 s sent 2 keep-alives and nothing else,
    and workerd ran no Durable Object code at all in that time.
  - Billed requests per hour, at most: the 10-minute sweep alarm and its
    ledger report (12 an hour) plus the keep-alives (3 an hour, if Cloudflare
    bills auto-responses at all), so about 15 an hour.
  - Before: 322 an hour with last round's "alone in this world" rate, and
    1,659 an hour with the original client. A free day now covers about
    6,300 lone-visitor hours.
  - A friend's join link was answered within about 100 ms, 0.2 m from where
    the lone visitor really was. Both saw each other 104 ms after the friend
    connected.

### Idle when nobody is on

- Neither the adapter nor the room core uses `setTimeout` or `setInterval`.
- The sweep alarm is armed only on a connection, and only re-armed while
  someone is connected: every 30 s or so with company, every 10 minutes
  with one quiet visitor.
- When the last socket goes (close, error, sweep or rest), the room:
  1. reports its meter;
  2. calls `deleteAlarm()`, so not even one stray sweep wakes it later.
- With nothing pending and no sockets left, the object hibernates and is
  then evicted.
- The ledger's only alarm fires once, at the end of a day that had visitors.
  It deletes that day's tag key and counts and schedules nothing more.
- `multiplayer/test/budget.test.js` covers this with spies on both timers and
  a stray alarm in an empty room. The load test's `idle` scenario confirms it
  on `wrangler dev` from workerd's own traces.

### Message budget

Every incoming message is billed (20 to one request), so clients send only
what someone would notice (`src/multiplayer/client.js`, `TIMING`):

- **Moving with company.**
  - Walking: at most every 100 ms, at least every 200 ms.
  - Riding: at most every 66 ms, at least every 133 ms.
  - In between, a pose is skipped when the receivers' straight-line guess
    from the last two samples would already show it. The tolerances
    (`POSE_PREDICTION`) are 4 cm, 0.05 rad, 2 cm of height, 0.3 m/s of
    speed, 0.05 of crouch, and 0.4 rad of wheel angle.
  - Turns, stops, jumps, crouches, emotes and seat changes are still sent at
    once.
  - Receivers cannot blend across a seat change, an emote or a crouch: they
    hold the last sample, then jump. So before sending one of these, the
    client first sends the pose it skipped a frame earlier. The jump stays
    one frame long instead of up to 200 ms of walking.
- **Alone in the whole room**: quiet, see [Alone in the room](#alone-in-the-room).
- **Alone in this world** (nobody else in the same space and layout). One
  pose a second at most while moving, which keeps the room's snapshot
  current for newcomers and join links. Discrete changes are still sent at
  once. The first pose from a newcomer switches back to full rate.
  - **No heartbeats if the room is empty.** When the room's head count (in
    every welcome and pong) says nobody else is connected, a still visitor
    sends nothing.
  - **Discovery heartbeat.** If others are in the room but none have been
    seen in this world, a still visitor repeats its pose every 5 s
    (`TIMING.discoveryHeartbeatMs`). Otherwise two still visitors whose first
    poses were both lost would never find each other until one of them moved.
    This happened on the harsh simulated network.
- **Standing still with company.** A heartbeat every 3 s (it was 2 s, and is
  no longer also sent while moving). Receivers drop a visitor after 12 s.
- **Pings.** 1/s for the first six pings, to sync the clock, then every 5 s.
  The client switches back to 1/s while a pong is overdue, so a lost pong
  costs a second, not a reconnect. The link is declared dead after 10 s of
  silence, as before. Alone in the room: no pings, only a keep-alive a
  minute (see [Alone in the room](#alone-in-the-room)).

### Join links

The pause menu's **Copy a link to join me** button appears while the shared
room is live. It copies the current gallery URL with
`?join=<room>-<invite code>`, for example
`/explore/immersive-gallery?join=2-k3j2abcde9x0`. The link holds nothing
personal: only a room index and a random 12-character code. The room gives
the code to that visitor alone, in the welcome (see [Cheats](#cheats) for
why it is not the visitor id).

Opening the link:

1. switches the visit to "together", even if the visitor chose alone before.
   This is not saved, and picking a mode in the entry panel overrides it;
2. connects to that room first and sends `hello` with `follow: <invite code>`;
3. receives a welcome with
   `follow: {id, space, layout, x, z, yaw}`; `{id}` when that visitor has
   not stepped into a world yet; or `{}` when nobody in the room holds the
   code.

Where the joiner ends up:

- **The friend is in the main gallery.** The joiner starts at a clear,
  walkable spot 1.3–3.2 m from the friend, in front of them first, facing
  them. The spot is clear of walls, furniture, parked chairs and other
  visitors (`src/utils/museumFollow.js`).
- **The friend is in an album wing.** When the walk starts, the page opens
  that album the normal way (`openAlbum`, the painting jump), so it loads and
  is tracked as usual. On arrival the joiner is placed beside the friend's
  latest position. By then the walk controls own the look direction, so the
  joiner keeps the arrival's facing.

When it does not work out, a short status line says why:

- The friend left: "…so you start at the entrance."
- Their room was full, so the joiner walked to another room.
- The album is not in this catalog.
- No clear spot was found.
- The shared gallery is resting, or cannot be reached. The joiner explores
  alone.

### Wrangler configuration

`multiplayer/wrangler.toml`:

- `migrations` use **`new_sqlite_classes`**. The Workers Free plan supports
  only SQLite-backed Durable Objects, so `new_classes` would fail to deploy on
  free. Never edit an applied migration. Append a new tag instead.
- `compatibility_date = "2026-11-01"`, `workers_dev = true`,
  `preview_urls = false`, `upload_source_maps = false`, and `keep_vars = false`
  (the dashboard cannot hold untracked variables).
- `observability.enabled = true` with `head_sampling_rate = 0.1` (see
  [Observability](#observability)).
- `ALLOWED_ORIGINS` holds only the production origins. `npm run dev` adds the
  loopback Vite origins with `--var`.
- No `account_id` is set. CI supplies `CLOUDFLARE_ACCOUNT_ID`.
  `ops/ci/multiplayer_release.py` rejects `account_id`, `route`, named
  environments, and any `routes` entry other than an exact `custom_domain`.

Wrangler is pinned in `multiplayer/package-lock.json` (currently 4.164.0) and
always runs from `multiplayer/node_modules/.bin`, never `npx wrangler@latest`.
`ws` is overridden to 8.23.4 because Miniflare's pinned 8.21.0 has a high
severity advisory (GHSA-37g9-w4hg-h9qr). It is used only for local dev.
Dependabot watches `/multiplayer` weekly.

## Free-plan costs and capacity

The daily allowances are in the [budget guard](#daily-budget-guard) table.
Check them against Cloudflare's pricing pages before relying on them.

- **Workers Logs Free:** a limited daily event allowance with short
  retention. When it runs out, logs are dropped and the Worker keeps running.
- **Worker size:** 3 MB compressed on Free. The bundle is about 60 KB raw and
  16 KB gzip. Its CI budget is 250,000 bytes raw and 80,000 gzip
  (`ops/ci/artifact_budgets.json`).
- **AWS:** one Secrets Manager secret, about $0.40 a month, plus negligible
  API calls (one read per deploy).

The [load test](#load-test) measured these on `wrangler dev`, with 12 bots
running the real client. "Before" is the client before the message-budget
changes (10 Hz poses, 2 s heartbeats, 1 Hz pings). "After" is the current
client. Billed requests are messages ÷ 20, plus about 120 sweep alarms an
hour per occupied room.

| A full room of 12… | Before: msg/s per client | After | Before: billed DO requests/h | After | Full-room hours per free day, before → after* |
|---|---|---|---|---|---|
| walking, emoting, riding (`gallery`) | 7.40 | 4.81 | 16,113 | 10,510 | 5.9 → **9.0 h** |
| standing, looking at photos (`still`) | 1.50 | 0.55 | 3,360 | 1,308 | 28 → **73 h** |
| one visitor walking alone (`solo`) | 8.55 | 1.12 | 1,659 | 322 | — |

\* Hours until the guard rests at 95,000 requests, with one room busy all
day. Four busy rooms use the day four times as fast: about 2.3 hours of four
full, active rooms.

The bots walk most of the time with short pauses. A real visitor stands and
looks far more, so a real day lands between the `gallery` and `still` rows.
The other limits do not bind:

- **Duration.** A busy room handles an event about every 20 ms. Charged at
  wall time, that is about 450 GB-s an hour, so 24 hours of one room fits the
  12,350 GB-s budget.
- **Rows written.** Sweep alarms plus ledger reports come to about 300 an
  hour per busy room. The 95,000 allowance covers more than ten room-days.
- **Workers requests.** Roughly one per visit, plus one for each full room
  walked past.

The site itself is unaffected when the shared room rests. Moving to Workers
Paid ($5 a month) removes the ceiling. If you do, raise `FREE_DAILY_LIMITS`
in `multiplayer/src/config.js` in the same change. The `BUDGET_*` variables
can only lower it.

## Local development

```bash
npm ci --prefix multiplayer            # pinned Wrangler, Vitest
npm --prefix multiplayer run dev       # ws://127.0.0.1:8787/room, local only
npm --prefix multiplayer run smoke:local   # Node client: health, 403, hello→welcome, ping→pong
python3 ops/ci/multiplayer_smoke.py --url ws://127.0.0.1:8787/room --origin http://localhost:5173
```

`npm run dev` is `wrangler dev --local`. It runs workerd and Miniflare on this
machine with a local Durable Object store in `multiplayer/.wrangler/`
(gitignored). It never needs `wrangler login`, and nothing reaches Cloudflare.
It allows `http://localhost:5173`, `http://127.0.0.1:5173`, and the 4173
preview ports as origins. Point the frontend at it with
`VITE_MULTIPLAYER_URL=ws://127.0.0.1:8787/room npm run dev`.

Tests and build:

```bash
npm --prefix multiplayer run test:coverage   # Vitest; ≥80% lines/branches/functions/statements
npm --prefix multiplayer run build           # wrangler deploy --dry-run --outdir dist/worker --metafile dist/metafile.json
python3 ops/ci/multiplayer_release.py package --output /tmp/release-multiplayer
python3 ops/ci/artifact_budget.py --output /tmp/mp-budget.json multiplayer --root /tmp/release-multiplayer/bundle
```

`multiplayer/test/museumRoomObject.test.js` and `router.test.js` cover the
adapter and router against a fake room. `realRoom.test.js` drives the real
`src/multiplayer/room.js` through the adapter: welcome, protocol N-1
acceptance, 4002, the thirteenth visitor's 4001, restore after eviction, and
alarm sweeps. `budget.test.js` covers the meter, the ledger, rooms resting
together, the router's resting note and 1013/over-limit handling, room
indexes, and empty rooms going idle. Coverage is kept at 100%.

### Load test

`tests/load/museum-room-load.mjs` runs headless protocol bots against a
`wrangler dev --local` that it starts, configures and stops for each
scenario (port 8788, a throwaway store). The bots run the real browser
client, `src/multiplayer/client.js`, through Vite's SSR loader. That means
the rate logic under test is the shipped one. They build their worlds with
the real layout code and the `?museum-fixture=archive` catalog, so their
`space`/`layout` fingerprints match a browser's; the `browsers` scenario
checks this. Each bot sends its own `CF-Connecting-IP`, which wrangler dev
passes through, so the per-address cap sees separate households.

```bash
npm ci --prefix multiplayer
# Every headless scenario (about 12 minutes):
node tests/load/museum-room-load.mjs --report=/tmp/museum-load.json
# A subset, longer measurement windows:
node tests/load/museum-room-load.mjs --scenarios=gallery,still,solo --duration=60
# Real tabs too: start a Vite dev server first, then
npx vite --host 127.0.0.1 --port 4351 --strictPort &
node tests/load/museum-room-load.mjs --scenarios=browsers --vite=http://127.0.0.1:4351
# "Before" numbers: point --client at a copy of an older src/multiplayer/
node tests/load/museum-room-load.mjs --scenarios=gallery,still,solo --client=/path/to/old/src/multiplayer
```

The scenarios:

| Scenario | What it does and checks |
|---|---|
| `gallery` | 12 bots in the main gallery: walking, emoting, crouching, 4 riding chairs. Reports message rates. |
| `still` | 12 bots standing (the quiet floor). |
| `solo` | 1 bot walking alone (alone-in-world rate). |
| `split` | 4 in the gallery, 1 in a 1-photo wing, 3 in a 7-photo wing, 4 in a 25-photo wing; three keep travelling through painting portals. Checks every roster holds exactly its own world. |
| `overflow` | 14 bots arriving one by one. Checks the first 12 are in room 1, the 13th and 14th walked to room 2, and room 2's two see only each other. |
| `follow` | Room 1 capped at 2 (`MAX_VISITORS`). A friend lands in room 2 and walks into a 7-photo wing. A join link `{room: 2, id}` answers with that wing and position; after the friend leaves, it answers "not found". |
| `budget` | `BUDGET_REQUESTS=220`, `BUDGET_WINDOW_MS=180000`. Twelve bots trip the guard mid-session. Checks that all rest, riders keep their chairs, rosters empty (others fade out), no upgrade is attempted until the window ends, and all rejoin (with seats) within the 2-minute jitter. With `--vite`, a real tab joins a bot in a 7-photo wing through a join link and starts a looping dance. The check then confirms the switch leaves the tab in the same wing, on the same spot, still dancing, with no remote avatars and a "resting" badge, and that the tab rejoins after the window ends. |
| `idle` | Six bots leave. From workerd's own traces (the local explorer API), checks the rooms reported, deleted their alarms, and ran nothing at all in the next 35 s. |
| `lone` | One bot walks alone for 130 s (or `--duration`, if longer). Checks that it sends only keep-alives and that workerd runs no Durable Object code meanwhile. Then a friend opens its join link: reports how fresh the answer was, and how soon each sees the other. |
| `abuse` | `ADDRESS_DAILY_REQUESTS=200` (test-only; 25,000 in production). Six honest bots walk while one address first tries 15 sockets in each of the 4 rooms and holds them, then floods pings at 50/s per socket and reopens everything 100 ms after each close. Checks that the address held at most 12 sockets, was limited (4014), and ended with none open, and that no honest visitor was disturbed or reconnected. |
| `cheat` | A hand-written client teleports 30 m, claims 30 m/s for 3 s, sends a stamp an hour ahead and one 5 s back, and sits on a bench seat a watcher already holds. Checks what the watchers receive: the teleport and the speed hack clamped to top speed, no stamp relayed more than a second ahead, and the seat kept by its first sitter. |
| `browsers` | For a 25-photo wing, a 7-photo wing and the gallery in turn: 10 bots, plus 2 Chrome tabs that join through a join link to a bot there (so they open the album themselves). Each tab renders 11 remote avatars. Reports frame time, the worst remote frame-to-frame speed and step (interpolation smoothness), and page errors. |

It exits non-zero when any check fails. `--report=<file>` also writes every
number as JSON.

- Run one load test at a time. Local wrangler instances share the trace
  store that the `idle` check reads.
- Do not run `npm --prefix multiplayer run test:coverage` while browser tabs
  are open on the Vite dev server. Vite reloads every page when the HTML
  report in `multiplayer/coverage/` changes, which resets the tabs in the
  middle of a check.

Results on 3 December 2026 (Apple Silicon, headless Chrome with
`--use-angle=metal`, `wrangler dev` 4.164.0):

- **Rates.** See the table in
  [Free-plan costs and capacity](#free-plan-costs-and-capacity). Split over
  the gallery and three wings, with travellers: 4.37 msg/s per client and
  9,551 billed requests/h. Before and after, each client receives about
  10 times what it sends; outgoing messages are free.
- **Overflow.** Bots 1–12 landed in room 1 and bots 13–14 in room 2. Each
  overflow bot made 2 upgrades: room 1 refused it, then room 2 accepted.
  Room 2's two visitors saw only each other.
- **Follow.** The joiner landed in room 2 and was told the friend's 7-photo
  wing and position. After the friend left, the joiner was told "not found".
- **Budget.**
  - The guard tripped 60–90 s into the run. All visitors rested until the end
    of the window; both riders kept their chairs; every roster emptied.
  - Zero upgrades were attempted while resting.
  - Everyone rejoined within 93–118 s of the window opening, inside the
    2-minute jitter, and the seats came back.
  - With `--vite`, the tab stayed in its wing, moved 0.00 m, kept dancing,
    showed 0 remote avatars and the "Shared gallery is resting — exploring
    alone" badge. After the window it rejoined, saw its two companions
    again, and was still dancing.
- **Idle.**
  - On leaving, the trace showed one ledger report, one ledger `put` and one
    `deleteAlarm`.
  - In the next 35 s workerd ran nothing: no alarm, no event.
- **Abuse** (5 December, test share of 200 requests per address; 12 sockets
  per address).
  - Of 60 sockets the script tried across the four rooms, 10 opened and
    stayed open (never more than 12); the rest were refused with 4029 or
    4001.
  - When it started flooding, it was limited (4014) 2.4 s later. It ended
    with no sockets open. The router alone turned away about 17,000 reopen
    attempts, at no Durable Object cost (Worker requests only).
  - The six honest visitors were untouched: no status change, no reconnect,
    4.64 msg/s sent each as usual.
- **Cheat.**
  - A 30 m teleport showed as 5.0 m.
  - 90 m claimed in 3 s showed as 26.0 m, never faster than 7.0 m/s between
    samples.
  - The teleport is sent right after an ordinary pose. After a silence the
    room allows the silence's worth of top-speed movement: 3 s of silence
    let a 30 m claim through as 23 m. That is the price of quiet lone
    visitors not being clamped when they wake.
  - A stamp an hour ahead reached watchers no later than their own clock.
  - The bench seat stayed with its first sitter.
- **Browsers.** Two tabs joined a bot through a join link in each world, so
  each opened the album itself and was placed 0.7–1.9 m from the bot. Each
  tab rendered 11 remote avatars.
  - Frame time: median 16.7 ms and p95 16.8 ms in every world (vsync-bound).
  - Worst remote frame-to-frame speed: 2.2–4.5 m/s in the 25-photo wing,
    4.5–5.0 m/s in the 7-photo wing, and 6.6–7.3 m/s in the gallery, where
    two bots ride chairs at 3.5 m/s. The worst single step was 0.16 m.
  - No page errors.
- **Existing checks.** `museum-multiplayer-check`, `museum-network-check`
  (local room, and `wrangler dev` with `MUSEUM_ROOM_URL`), and
  `museum-player-collision-check` on the standard network all pass. The
  network check's dance phase error was 1–26 ms (limit 50 ms). On the harsh
  network (`latency:300,jitter:120,loss:0.1`) against `wrangler dev`, two
  runs of `riders-bump` showed no overlap frames. The 11 cm overlap seen
  once before did not reproduce, and its cause is unknown.

## Deploy flow

The quality gate (`_quality.yml`, job `multiplayer`) runs on every pull
request and push. It is the fifth coverage domain:

1. `npm ci --ignore-scripts --prefix multiplayer`, then `test:coverage`.
   Vitest thresholds fail below 80%.
2. `npm run build` runs `wrangler deploy --dry-run`, producing the exact bundle
   and an esbuild metafile.
3. `multiplayer_release.py package` creates `release-multiplayer/` with:
   - `bundle/worker.js`;
   - `wrangler.json`: the source config with `main = bundle/worker.js` and
     `no_bundle = true`;
   - `artifact.json`: the digest, protocol version, compatibility date, and
     input list.

   It refuses the bundle if any input is outside `multiplayer/src/` or
   `src/multiplayer/`. A new shared import must be reviewed and added to
   `ALLOWED_INPUT_ROOTS`, because it changes what the Worker runs.
4. `release_guard.py build-manifest`, then the multiplayer artifact budget.
5. The `dependency-workflow-security` job runs `npm audit` and builds a
   CycloneDX SBOM for `multiplayer/`.

`release-production.yml` (push to `main`):

```text
quality → attest ─┬─ backend-plan → backend-deploy → backend-smoke ─┐
                  └─ multiplayer-deploy ────────────────────────────┴─ frontend-deploy → cleanup → record
```

- `attest` verifies the multiplayer manifest and digest and adds build
  provenance and SBOM attestations for `release/multiplayer/manifest.json`.
- `multiplayer-deploy` runs only when `vars.VITE_MULTIPLAYER_URL` is set. It:
  1. verifies the manifest and recomputes the digest;
  2. runs `multiplayer_release.py scope`, a credential-free `GET /health`.
     Deployment is skipped only when the live `artifact` equals this
     artifact's digest. An unknown, unreachable, or different value requires a
     deploy. This mirrors `backend_scope.py`: the comparison is against what
     is actually live, not the previous push.
  3. installs the pinned Wrangler from the lockfile;
  4. assumes `AWS_MULTIPLAYER_ROLE_ARN` through OIDC and checks the account;
  5. runs `multiplayer_release.py deploy`, which:
     - reads the token with `ssm:GetParameter`, or from its old secret while
       the parameter isn't there or the role can't read it yet, and prints
       which of the two it used;
     - validates its shape and prints `::add-mask::` before anything else;
     - copies the verified bundle into a temporary directory and re-checks
       the digest;
     - runs `wrangler deploy --config wrangler.json --var RELEASE_SHA:<sha> --var ARTIFACT_SHA256:<digest>`.

     The token is passed only in the child process environment, never on the
     command line, in a file, or in `GITHUB_ENV`. AWS credentials are stripped
     from Wrangler's environment, and telemetry is off;
  6. runs `multiplayer_smoke.py` whether or not it deployed. The smoke
     requires `/health` to report this artifact, a hostile Origin to get 403,
     and the site Origin to get `hello`→`welcome` and `ping`→`pong`. It
     retries 3 times, 5 s apart.
- `frontend-deploy` waits for `multiplayer-deploy` to succeed or be skipped,
  so a client that needs a new protocol never ships before its server. The
  room accepts the current and previous `PROTOCOL_VERSION`, so tabs still
  running the old frontend keep working after the Worker updates. Bump the
  protocol by at most one version per release.
- `backend_scope.py` treats `multiplayer/` as non-backend, so a Worker-only
  change does not trigger a SAM release.

## Rollback

- **Normal:** run `manual-release.yml` with the earlier successful run ID and
  SHA, and `layers=multiplayer`. This redeploys that run's attested Worker
  bundle. The job refuses the rollback if it would lower the live room's
  protocol version (`--refuse-protocol-downgrade`), because visitors on the
  current frontend would then get 4002.
- **Across a protocol bump:** use `layers=all`, which deploys backend, then the
  Worker, then the frontend from the same release.
- **Emergency** (CI unavailable): in the Cloudflare dashboard, open Workers &
  Pages → `ian-photography-museum` → Deployments, then choose Rollback on the
  previous version. The next `main` push sees the digest mismatch on
  `/health` and redeploys the attested bundle. Record what you did.
- **Durable Object migrations cannot be rolled back.** Do not delete or rename
  `MuseumRoom` without a new `deleted_classes` or `renamed_classes` migration.
  Deleting the class destroys the object's state. Today that state is only
  socket attachments.
- **To turn multiplayer off at once (kill switch),** open the Cloudflare
  dashboard: Workers & Pages → `ian-photography-museum` → Settings → Domains &
  Routes, and disable the `workers.dev` route. Every visitor drops to "Offline —
  exploring alone" within seconds and keeps playing solo. Clients retry with
  backoff, which stretches to minutes, so nothing piles up. Re-enable the route
  to turn it back on. A later `main` deploy re-enables it (`workers_dev = true`),
  so for a lasting switch-off also do the next step.
- **To remove multiplayer from the site,** clear `VITE_MULTIPLAYER_URL` and
  redeploy the frontend. Pages then never connect, and the Worker stays idle at
  no cost.

Every deploy restarts the Durable Object and disconnects every socket. The
client must reconnect with backoff and send `hello` with its `resume`
token. The room keeps a visitor's ID when that ID is free.

## Observability

- **Workers Logs:** in the Cloudflare dashboard, open Workers & Pages →
  `ian-photography-museum` → Observability. Logging is on, sampled at 10%
  because every WebSocket message is a Durable Object invocation. To debug,
  raise `head_sampling_rate` in a reviewed change.
- **Metrics:** the same Worker page shows requests, errors, and CPU, and
  Durable Objects shows the `MuseumRoom` namespace's requests, duration, and
  WebSocket counts.
- **Live tail:** run `wrangler tail` from a laptop with your own login. The CI
  token deliberately cannot tail.
- **Health:** `curl https://<room host>/health` shows the live release SHA,
  artifact digest, and protocol version.
- **CI evidence:** the workflow summary records whether multiplayer deployed
  (`true`, `false`, or `not-configured`). The `multiplayer-coverage` and
  `multiplayer-artifact-budget` artifacts are kept for 30 days.

The worker logs no visitor data. Client addresses are only ever handled as
truncated hashes.

## Failure modes

| Symptom | Likely cause | Action |
|---|---|---|
| `multiplayer-deploy` fails at "Upload" with an authentication error | Token expired, revoked, or missing permission | Rotate the token (Owner setup steps 3–4), then re-run the job. |
| Fails at "Upload" with "could not be read" | Parameter missing or renamed, role not deployed, or wrong `AWS_MULTIPLAYER_ROLE_ARN` | Run the preflight with `--check-multiplayer-token`. Check the bootstrap outputs. |
| Smoke: "does not report the expected artifact" | Edge propagation lag (retried) or a manual dashboard change | Re-run. If it persists, compare `/health` with `artifact.json`. |
| Smoke: "did not refuse a hostile origin" | `ALLOWED_ORIGINS` widened | Fix `wrangler.toml`. Never use wildcards. |
| Browser console shows a CSP `connect-src` violation | CSP not updated, or wrong origin | Owner setup step 6. |
| Visitors closed with 4001 | Room full (12), or 16 sockets open | Expected. The client walks on to the next room, and shows "Gallery is full" only when all rooms are full. |
| Visitors closed with 4029 | More than 12 tabs or devices behind one address, across all rooms | Expected. Raising the limit is a reviewed `wrangler.toml` change (it cannot exceed a room's 12). |
| Visitors closed with 4002 | Client and room protocols are more than one version apart | Deploy order or rollback issue. Use `layers=all`. |
| Visitors closed with 4014; badge "Shared visits paused for your network" | That network used its 25,000-request share of the day (or flooded) | Expected for scripts. A real household should never get there; if one does, raise `ADDRESS_SHARE` in `multiplayer/src/config.js`. It resets at 00:00 UTC. |
| Visitors closed with 4013 `resting`; badge "Shared gallery is resting" | The budget guard reached 95% of a free daily allowance | Expected. Rooms reopen at 00:00 UTC by themselves, and clients reconnect within two minutes of it. To see which metric tripped, check the dashboard's Durable Object metrics. |
| Upgrade fails, the Worker returns error 1027, or visitors get 1013 | Cloudflare's own daily limit was reached before the guard tripped (for example, traffic the guard cannot see), or a Durable Object call failed | Clients back off up to 5 minutes and show "Shared gallery unavailable". It waits for 00:00 UTC, or move to Workers Paid. |
| Many visitors in room 2+ while room 1 has space | Expected after departures: people stay in the room they joined | Nothing to do. Newcomers fill the lowest room with space. |
| Package step: "outside the reviewed multiplayer roots" | The room core imported a module outside `src/multiplayer/` | Keep shared code in `src/multiplayer/`, or review and extend `ALLOWED_INPUT_ROOTS`. |

## Owner setup

Do these once, in order. Steps 1–4 happen outside the repository. No step
needs a GitHub secret.

1. **Create the Cloudflare account.**
   1. Sign up at <https://dash.cloudflare.com/sign-up> with the site's admin
      email, verify the email, and turn on two-factor authentication (My
      Profile → Authentication).
   2. Open Workers & Pages and finish onboarding. When asked, choose the
      account's `workers.dev` subdomain, for example `iantruong`. The room URL
      becomes `wss://ian-photography-museum.<subdomain>.workers.dev/room`.
   3. Copy the **Account ID**: Account Home → the account's ⋯ menu → Copy
      account ID, or the right column of Workers & Pages. It is 32 hex
      characters and not a secret.
   4. Stay on the Free plan. No payment method is needed.

2. **Choose the room hostname.** Use the `workers.dev` hostname from step 1.2.
   The site's DNS is in Route 53 (with DNSSEC), and a Workers custom domain
   requires the zone to be on Cloudflare, so a hostname such as
   `multiplayer.iantruongphotography.com` would mean moving the whole zone.
   See [Optional custom domain](#optional-custom-domain).

3. **Create the scoped API token.**
   1. Open My Profile → API Tokens → Create Token → Create Custom Token.
   2. Name it `github-actions-museum-multiplayer`.
   3. Add these permissions:
      - Account → **Workers Scripts** → **Edit**. This covers uploading the
        script, the Durable Object class and migration, `workers.dev`
        enablement, and variables.
      - Account → **Account Settings** → **Read**. Wrangler reads account
        metadata during deploy.
      - Only for a custom domain later: Zone → **Workers Routes** → **Edit**
        on that one zone.
   4. Under Account Resources, choose Include → *your account* (not "All
      accounts").
   5. Leave Client IP Address Filtering empty, because GitHub runner IPs vary.
   6. Set a TTL end date, for example 12 months, and note it for rotation.
   7. Continue to summary → Create Token, and copy the token once. Optionally
      check it yourself:
      `curl -s -H "Authorization: Bearer <token>" https://api.cloudflare.com/client/v4/user/tokens/verify`.

   There is no separate "Durable Objects" permission. Durable Object
   namespaces belong to the Worker script.

4. **Store the token in AWS Parameter Store** (production account,
   `us-west-2`). Run the helper yourself, with the AWS CLI signed in:

   ```bash
   CLOUDFLARE_ACCOUNT_ID=<account id> ./ops/multiplayer_store_token.sh
   ```

   It asks you to paste the token without showing it, checks with Cloudflare
   that the token is active for that account, and stores the bare token under
   `/ian-photography/multiplayer/cloudflare-api-token`. The first run creates
   the parameter and later runs replace its value, so the same command rotates
   it. The token never reaches shell history, the process list or the output.
   Afterwards, delete any older token in Cloudflare.

   The parameter is a standard `SecureString` with the AWS-managed `aws/ssm`
   key. Neither has a monthly charge, and that key's policy lets the role
   decrypt through Parameter Store.

   **Moving a token stored before January 2027.** It is still in Secrets
   Manager, which charges for each secret. Releases keep working throughout:

   1. Copy it with `./ops/multiplayer_store_token.sh --from-secrets-manager`.
   2. Deploy the bootstrap stack (step 5). The change set should only
      **Modify** `MultiplayerDeployRole`.
   3. Check that the role may read it; this must print `allowed`:

      ```bash
      aws iam simulate-principal-policy --policy-source-arn \
        arn:aws:iam::AWS_ACCOUNT_ID:role/ian-photography-github-production-multiplayer \
        --action-names ssm:GetParameter --resource-arns \
        arn:aws:ssm:us-west-2:AWS_ACCOUNT_ID:parameter/ian-photography/multiplayer/cloudflare-api-token \
        --query 'EvaluationResults[].EvalDecision' --output text
      ```

   4. Delete the old secret. It can be restored for 30 days and costs nothing
      meanwhile:

      ```bash
      aws secretsmanager delete-secret --region us-west-2 \
        --secret-id ian-photography/multiplayer/cloudflare-api-token --recovery-window-in-days 30
      ```

5. **Deploy the updated CI bootstrap stack.** It adds the role
   `ian-photography-github-production-multiplayer` and the output
   `MultiplayerRoleArn`. Follow
   [Bootstrap preflight and deployment](CI_CD.md#bootstrap-preflight-and-deployment)
   from a reviewed commit:

   ```bash
   python3 ops/ci_bootstrap_preflight.py \
     --provider-mode use-existing \
     --existing-provider-arn arn:aws:iam::AWS_ACCOUNT_ID:oidc-provider/token.actions.githubusercontent.com \
     --expected-account-id AWS_ACCOUNT_ID \
     --check-multiplayer-token
   cfn-lint ops/ci_bootstrap_template.yaml
   aws cloudformation deploy \
     --region us-west-2 \
     --stack-name ian-photography-ci-bootstrap \
     --template-file ops/ci_bootstrap_template.yaml \
     --capabilities CAPABILITY_NAMED_IAM \
     --no-execute-changeset \
     --parameter-overrides \
       GitHubOidcProviderMode=use-existing \
       ExistingGitHubOidcProviderArn=arn:aws:iam::AWS_ACCOUNT_ID:oidc-provider/token.actions.githubusercontent.com
   ```

   Review the change set. It should be a single **Add** of
   `MultiplayerDeployRole` (plus the new output), with no Modify or Replace of
   existing roles. Execute it with
   `aws cloudformation execute-change-set --region us-west-2 --stack-name ian-photography-ci-bootstrap --change-set-name <name>`,
   then validate the new role's policy with IAM Access Analyzer.

6. **Allow the room in the site CSP.** Add the exact origin to
   `ops/frontend_cloudfront_baseline.json` as
   `"multiplayer_origin": "wss://ian-photography-museum.<subdomain>.workers.dev"`
   and commit it, so every later edge run keeps it. Then run
   `ops/cloudfront_frontend.py` with the full current argument set:

   1. Use the same arguments as the latest run in
      [PHOTO_ORIGINAL_COMPARISONS.md](PHOTO_ORIGINAL_COMPARISONS.md), with a
      fresh ETag.
   2. Run a dry run and review it. Only the HTML, static, and immutable
      response-header policies' `connect-src` should change.
   3. Run again with `--apply`.

   `--multiplayer-origin wss://…` overrides the baseline for a one-off run.
   Response-policy content changes do not alter the distribution
   configuration hash. If the audit reports `distribution` drift anyway,
   regenerate `ops/ci/frontend_edge_contract.json` as described in
   [PRIVATE_MEDIA.md](PRIVATE_MEDIA.md#regenerate-the-edge-contract).

7. **Add the GitHub repository variables** (Settings → Secrets and variables
   → Actions → Variables → New repository variable). They are variables, not
   secrets:

   | Variable | Value |
   |---|---|
   | `AWS_MULTIPLAYER_ROLE_ARN` | Bootstrap output `MultiplayerRoleArn` |
   | `CLOUDFLARE_ACCOUNT_ID` | Account ID from step 1.3 |

8. **Turn it on.** Add `VITE_MULTIPLAYER_URL` =
   `wss://ian-photography-museum.<subdomain>.workers.dev/room`. Then push a
   commit to `main`, or re-run the latest `Release production` run. The
   quality gate builds the frontend with the URL. `multiplayer-deploy` then:
   1. creates the Worker and applies migration `v1` (`MuseumRoom`, SQLite);
   2. smokes the room;
   3. lets `frontend-deploy` continue.

   Set this variable last. Setting it starts the deploy job, which fails (and
   so blocks the frontend) if steps 3–7 are incomplete.

9. **Verify.**
   1. `curl -s https://ian-photography-museum.<subdomain>.workers.dev/health`
      shows `"release"` equal to the deployed commit and `"protocol"`.
   2. The workflow summary shows `multiplayer-deploy: success` and
      `Multiplayer deployment required: true`. A second push with no Worker
      change shows `false`, with the smoke still passing.
   3. Open the gallery in two browsers and confirm both avatars appear.
   4. In the Cloudflare dashboard, Workers & Pages →
      `ian-photography-museum` shows one deployment whose message starts with
      `release <sha>`.

### Optional custom domain

`multiplayer.iantruongphotography.com` is possible only if the
`iantruongphotography.com` zone moves to Cloudflare DNS. That means changing
nameservers away from Route 53 and redoing DNSSEC (see `dns_hardening.py` and
`dnssec-key-template.yaml`). It is not recommended for this alone. If the zone
moves:

1. Add `routes = [{ pattern = "multiplayer.iantruongphotography.com", custom_domain = true }]`
   to `wrangler.toml`. The release tooling accepts only this exact
   `custom_domain` form.
2. Grant the token Zone → Workers Routes → Edit on that zone.
3. Change the CSP origin and `VITE_MULTIPLAYER_URL` to the new host, applying
   the CSP first.
4. Keep `workers_dev = true` until clients have moved, then set it to `false`
   in a later release.
