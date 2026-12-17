# Secret Santa, Sorted — Hackathon Architecture & Privacy Write-Up

## 1. The Problem
Cross-city Secret Santa exchanges among friends break down in three predictable ways:
1. **Constraint Deadlocks:** Couples, roommates, and "no repeat from last year" rules cause naive random shuffles to fail or violate exclusions.
2. **Spoiler Organizers:** Spreadsheets and traditional draw sites expose the full assignment table to whoever runs the group.
3. **Late Dropouts:** When someone drops out after the draw, either everyone must re-draw (ruining already-bought gifts) or the organizer must peek at private matches to patch the chain manually.

## 2. Solution & Algorithmic Core
**Secret Santa, Sorted** treats the exchange as a constrained directed graph problem solved entirely server-side inside AWS Lambda:
- **Randomized Hopcroft-Karp Solver:** Models active participants as a bipartite graph excluding self-loops and organizer-defined symmetric/directed exclusions. Shuffling giver order and adjacency lists with `crypto.randomInt` ensures fair randomness while Hopcroft-Karp guarantees a solution on the first pass whenever one exists—returning an exact **Hall's Marriage Theorem** bottleneck diagnostic if impossible.
- **3-Tier Blind Late-Dropout Engine:** When participant `B` drops out (`A -> B -> C`):
  1. **Tier 1 (Surgical Splice):** Reassign `A -> C` (1 Santa updated).
  2. **Tier 2 (Minimal 2-Swap):** If `A -> C` is excluded or forms a self-loop, swap with one existing edge `X -> Y` (`A -> Y`, `X -> C`; 2 Santas updated).
  3. **Tier 3 (Minimum-Perturbation Re-Solve):** Run Minimum-Cost Maximum-Flow (cost `0` for preserved edges, `1` for changed edges) to disturb the strict mathematical minimum number of Santas.
  All changes commit atomically via DynamoDB `TransactWriteItems`, writing only an anonymized message to the **Blind Audit Log**.

## 3. Privacy-by-Design Guarantees
Zero-knowledge isolation is enforced across every layer:
- **Cognito JWT `sub` Enforcement:** API Gateway HTTP API validates the Cognito JWT; `GET /exchanges/{id}/my-match` queries ONLY `PK = EXCHANGE#<id>, SK = MATCH#<callerSub>`. Full assignment maps are never returned by any endpoint or stored in browser state.
- **Blind Animations & World Map:** The draw orbit modal and inline SVG World Map render participant cities/counts only—never arrows, lines, or pairing order hints.
- **Bedrock Zero-PII Prompts:** `POST /exchanges/{id}/gift-ideas` strips all giver identifiers, giftee names, emails, cities, and street addresses, forwarding only anonymous wishlist titles/notes/prices and budget cap to `ConverseCommand` behind a 3/UTC-day DynamoDB TTL rate limiter.
- **SES Zero-Assignment Emails:** Scheduled reminder emails contain only exchange name, reminder type, deadline, sign-in link, and a signed HMAC-SHA256 one-click unsubscribe link (`GET /unsubscribe?token=...`).
- **Giver-Only Budget Tracker:** Stored at `SK = BUDGET#<giverSub>` and locked exclusively to the authenticated giver's `sub`.

## 4. How Each AWS Service Fits (Strictly Free Tier Friendly)
- **AWS Amplify Gen 2 & Hosting:** Static Next.js 14 export (`out/`) + CDK infrastructure-as-code (`amplify/backend.ts`) with zero NAT Gateways, EC2, or RDS.
- **Amazon Cognito:** Email sign-up/sign-in and JWT issuer.
- **Amazon API Gateway HTTP API + AWS Lambda:** Stateless TypeScript API (`lambda/handler.ts`) and reminder dispatcher (`lambda/reminder.ts`).
- **Amazon DynamoDB:** Single-table `PAY_PER_REQUEST` store with `GSI1` for invite-code and user-exchange lookups, `TransactWriteItems` for atomic draws/dropouts, and `ttl` for 48-hour rate-limit cleanup.
- **Amazon Bedrock (`us.amazon.nova-micro-v1:0`):** Low-cost gift brainstorming via `ConverseCommand` with least-privilege IAM scoped to the inference profile and foundation model.
- **Amazon EventBridge Scheduler + Amazon SES:** One-time automated Shipping and Exchange-Day reminder schedules with SES Sandbox resilience.
