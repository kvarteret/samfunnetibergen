# Lekeplass

The realtime server behind "Spill med andre" in partymodus. It is a Cloudflare
Worker with one Durable Object per page (built with
[partyserver](https://github.com/cloudflare/partykit), the successor to
PartyKit). The server relays each visitor's steered mascot to everyone else on
the same page and keeps no history.

- `src/protocol.ts` is the wire format. The website imports it as
  `@samfunnet/party/protocol`, and both ends validate what they receive.
- `src/index.ts` is the Worker and the `Lekeplass` room. It checks the
  connection's `Origin` against `ALLOWED_ORIGINS`, caps a room at 40 players,
  and drops more than 30 messages a second from one connection.

## Local development

```bash
npm run dev:party
NEXT_PUBLIC_PARTY_HOST=localhost:1999 npm run dev:web
```

## Deploy

The production release workflow (`.github/workflows/release-production.yml`)
deploys the Worker together with the website, but only when the Worker that
would run actually changes. `scripts/fingerprint.mjs` hashes the bundle
wrangler would upload together with `wrangler.jsonc`, and every deploy records
that fingerprint in the version message. The release compares it with the live
version's (`npm --workspace @samfunnet/party run deploy:check`). So website
changes, dependency bumps that do not reach the Worker bundle, tests, docs and
comments never redeploy it. A live version without a fingerprint, such as one
deployed with plain `wrangler deploy`, is redeployed once.

The Worker goes out after the staged website passes its smoke tests and before
promotion, then must answer `/health`. If either step fails, the website is not
promoted. Keep the Worker compatible with the website that is live for those
few minutes.

CI authenticates with `CLOUDFLARE_API_TOKEN` from Infisical's Samfunnet
Deployments project (`/party`, `prod`). The account is pinned in
`wrangler.jsonc`. The website finds the Worker through `NEXT_PUBLIC_PARTY_HOST`
(`samfunnet-lekeplass.samfunnetibergen.workers.dev`), and `ALLOWED_ORIGINS`
lists the origins that may connect.

To deploy by hand, for example to hotfix the Worker alone (this records the
fingerprint too):

```bash
npx wrangler login
npm --workspace @samfunnet/party run deploy
```

## Central infoskjerm controls

Open `/infoskjerm` on the physical display. Open `/infoskjerm?player=Anna` on
one or more phones to join. Each connection gets a random penguin, hedgehog,
skunk or badger; names are internal and never displayed or included in the
screen roster. Repeated names and animals still create separate players. The
controller shows the assigned animal and touch arrows, with WASD and arrow-key
support too. Hold ↑ for a higher jump, tap it again for a double jump, and use
↓ to drop through a ledge.

The dedicated `infoskjerm-central` room relays button inputs. The physical
screen runs movement, ledge collisions and power-ups. Controllers cannot send
positions into that room. Multiple physical screens receive the same inputs
and run their own scenes. Losing controller input for a second releases held
buttons; disconnecting removes the animal. Player animals stay visible outside
the ambient mascot schedule.

Production requires `NEXT_PUBLIC_PARTY_HOST` and the
`partymodus-spill-med-andre` PostHog flag enabled for the `infoskjerm` distinct
ID. The existing `/api/infoskjerm/party` endpoint evaluates this flag separately
from `infoskjerm-maskoter`, without initializing browser analytics. Local
development skips the multiplayer flag. Deploy both the Worker and website
for this protocol extension.

## Subway Surfers on the infoscreen

A controller may join with an optional `game` (currently only `subwaysurfers`),
taken from `?player=…&game=subwaysurfers`. While the `infoskjerm-subway-surfers`
PostHog flag is on, the infoscreen runs the game for the first connected
controller that asked for it, whatever the screen's own URL, and the room is
joined even without the multiplayer flag. The game never starts for a plain
`?player=…` controller. Deploy the Worker with the website: an older Worker drops
`game` and the game would never start.

## Roseball single screen

While `SINGLE_SCREEN` is on (`apps/web/src/lib/single-screen.ts`), the public
site is one screen: `/nb` and `/en` ask each visitor to pick a penguin,
hedgehog, skunk or badger, then everyone steers their animal in the shared
`roseball` room, whatever their locale. Other localized pages redirect to their
locale's home. The room uses the ordinary page protocol. Adding an animal
changes `mascots` in the protocol, so deploy the Worker with the website, or an
older Worker drops the new animal's moves. The `partymodus-spill-med-andre`
PostHog flag must be on for visitors to see each other. Set `SINGLE_SCREEN` to
`false` to bring the full site back.