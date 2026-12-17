# Secret Santa, Sorted

A zero-knowledge, cross-city Christmas gift exchange application built strictly within **AWS Free Tier / Always Free** limits using **AWS Amplify Gen 2**, **Amazon Cognito**, **AWS Lambda**, **API Gateway HTTP API**, and **Amazon DynamoDB**.

---

## Problem Statement & Solution Overview

Organizing a Secret Santa exchange among friends across different cities usually breaks down in three places:
1. **Constraint Violations & Naive Shuffle Deadlocks:** Couples, roommates, or repeat matches from last year ("Alex cannot draw Sam") often cause naive random shuffles to deadlock or fail mid-draw.
2. **Broken Privacy:** Organizers using spreadsheets or naive draw tools end up seeing everyone's matches, spoiling the surprise.
3. **Late Dropouts:** When someone drops out *after* names are drawn, reshuffling the whole group forces everyone to change gifts—or forces the organizer to peek at who had whom in order to fix it manually.

**Secret Santa, Sorted** solves all three:
- **Exact Constrained Derangement Solver:** Uses **Randomized Hopcroft-Karp** bipartite matching in AWS Lambda, guaranteeing a valid draw on the first pass whenever one mathematically exists, and returning an exact **Hall's Marriage Theorem** bottleneck diagnostic if impossible.
- **Zero-Knowledge Organizer Privacy:** `MATCH#<giverSub>` items are isolated in DynamoDB and queried exclusively via the caller's verified Cognito JWT `sub` on `GET /exchanges/{id}/my-match`. Full assignment maps are never returned by any API endpoint or stored in client state.
- **3-Tier Blind Late-Dropout Reassignment:** Reassigns the minimum possible number of Santas atomically via DynamoDB `TransactWriteItems` while returning only an anonymized audit summary to the organizer.

---

## Architecture

```mermaid
flowchart LR
    Browser["Next.js 14 + Tailwind CSS\n(Amplify Hosting Static Export)"] -->|Sign Up / Sign In / JWT| Cognito["Amazon Cognito User Pool"]
    Browser -->|HTTPS + Bearer JWT| APIGW["Amazon API Gateway HTTP API\n(Cognito JWT Authorizer)"]
    APIGW -->|Verified JWT claims.sub| Lambda["AWS Lambda\n(Node.js 20 / TypeScript)"]
    Lambda -->|TransactWriteItems & Query| DDB[("Amazon DynamoDB\nSingle-Table, PAY_PER_REQUEST")]
```

### Strict AWS Free-Tier Guardrails
- **No NAT Gateways, No EC2, No RDS, No VPCs, No Paid SaaS.**
- **Amplify Hosting:** Static Next.js export (`output: 'export'`) served with zero SSR Lambda@Edge costs.
- **Amazon Cognito:** Always Free up to 50,000 MAUs.
- **AWS Lambda:** 256 MB memory, Always Free 1M requests + 400,000 GB-seconds/month.
- **Amazon DynamoDB:** `PAY_PER_REQUEST` On-Demand single-table design, Always Free 25 GB storage.

---

## Core Algorithms

### 1. Constrained Derangement Solver (`shared/engine/solver.ts`)
1. Active participants $P = \{p_1, \dots, p_n\}$ form a bipartite graph $G = (U, V, E)$ where $(u, v) \in E$ iff $u \ne v$ and $(u, v)$ is not in the symmetric or directed exclusion set.
2. Both the giver order $U$ and each giver's allowed receiver list $\text{adj}[u]$ are Fisher-Yates shuffled using `crypto.randomInt`.
3. **Hopcroft-Karp** computes a maximum bipartite matching in $O(E\sqrt{V})$. Because it is exact, it never suffers from naive shuffle-and-retry deadlocks.
4. If max matching size $< n$, alternating-path BFS from unmatched givers extracts the exact **Hall violator subset** $Z_U \subseteq U$ with $|N(Z_U)| < |Z_U|$ (plus any zero-out-degree or zero-in-degree participants) without mutating DynamoDB.

### 2. 3-Tier Blind Late-Dropout Engine (`shared/engine/dropout.ts`)
Suppose participant $B$ drops out after the draw, where $A \to B$ and $B \to C$:
1. **Tier 1 — Minimal Surgical Splice:** If $(A, C)$ is valid ($A \ne C$ and not excluded), reassign $A \to C$ and bump `matchVersion` only for $A$ (**1 Santa reassigned**).
2. **Tier 2 — Minimal 2-Swap:** If $(A, C)$ is forbidden (or $A = C$ in a 2-cycle), locate an existing active match $X \to Y$ where $(A, Y)$ and $(X, C)$ are both valid, and swap only those two edges (**2 Santas reassigned**).
3. **Tier 3 — Minimum-Perturbation Re-Solve:** Construct a flow network on $P \setminus \{B\}$ where preserved edges $(u, v) \in M_{\text{old}}$ have cost `0` and new allowed edges have cost `1`, and solve **Minimum-Cost Maximum-Flow** (SPFA) to guarantee the strict mathematical minimum number of disturbed Santas.

All updates—marking $B$ `DROPPED_OUT`, deleting `MATCH#B`, updating affected `MATCH#*` records, bumping affected participants' `matchVersion`, and appending an anonymized `AUDIT#*` entry—are committed atomically via DynamoDB `TransactWriteItems`.

---

## Local Verification & Testing

```bash
# Install dependencies (Node.js 20 LTS required)
npm install

# Run unit tests (solver, 3-tier dropout, JWT & zero-knowledge privacy)
npm test

# Type-check Lambda, Amplify backend, and Next.js frontend
npm run typecheck

# Build static production bundle
npm run build
```

---

## Step-by-Step AWS Deployment (Amplify Gen 2)

### Prerequisites
- Node.js 20 LTS and npm
- An AWS account with credentials configured locally (`aws configure`) for sandbox testing, or a Git repository connected to AWS Amplify Hosting.

### Option A: Live Developer Sandbox (`ampx sandbox`)
1. Deploy Cognito, DynamoDB, Lambda, and API Gateway HTTP API into your AWS sandbox:
   ```bash
   npx ampx sandbox
   ```
2. Copy the generated `amplify_outputs.json` into `public/` so the static frontend reads your live Cognito & API URL at runtime:
   ```powershell
   Copy-Item amplify_outputs.json public/amplify_outputs.json
   ```
3. Run the Next.js frontend locally against live AWS:
   ```bash
   npm run dev
   ```
4. Sign up via Cognito email, create an exchange, click **Quick Demo Seeder (DynamoDB)**, inspect Feasibility, click **Run Constrained Secret Draw**, and test **Drop Out** to see the **Blind Audit Log** update live.

### Option B: Production CI/CD via AWS Amplify Hosting
1. Push this repository to GitHub/GitLab/CodeCommit.
2. Open **AWS Amplify Console** -> **Create new app** -> connect your repository.
3. Amplify automatically detects `amplify.yml` (which deploys `npx ampx pipeline-deploy` for the backend and builds `out/` for static frontend hosting).
4. Note: Before building the static bundle in CI, copy `amplify_outputs.json` into `public/` in `amplify.yml` if not committed, or configure `NEXT_PUBLIC_COGNITO_USER_POOL_ID`, `NEXT_PUBLIC_COGNITO_CLIENT_ID`, and `NEXT_PUBLIC_API_URL` in Amplify Environment Variables.

---

## Open-Source Credits & Licenses

| Library | Purpose | License |
| :--- | :--- | :--- |
| [Next.js](https://github.com/vercel/next.js) | React framework & static export build | MIT |
| [React & React DOM](https://github.com/facebook/react) | UI rendering library | MIT |
| [Tailwind CSS](https://github.com/tailwindlabs/tailwindcss) | Utility-first styling | MIT |
| [Lucide React](https://github.com/lucide-icons/lucide) | Crisp winter & UI icons | ISC |
| [AWS Amplify JS (`aws-amplify`)](https://github.com/aws-amplify/amplify-js) | Cognito authentication & session tokens | Apache-2.0 |
| [Amplify UI React (`@aws-amplify/ui-react`)](https://github.com/aws-amplify/amplify-ui) | Cognito Authenticator UI components | Apache-2.0 |
| [AWS Amplify Gen 2 Backend (`@aws-amplify/backend`)](https://github.com/aws-amplify/amplify-backend) | IaC definition for Cognito & CDK stacks | Apache-2.0 |
| [AWS CDK (`aws-cdk-lib`)](https://github.com/aws/aws-cdk) | DynamoDB, Lambda, and HTTP API constructs | Apache-2.0 |
| [AWS SDK for JavaScript v3 (`@aws-sdk/client-dynamodb`, `lib-dynamodb`)](https://github.com/aws/aws-sdk-js-v3) | DynamoDB DocumentClient & transactions | Apache-2.0 |
| [TypeScript](https://github.com/microsoft/TypeScript) | Static type checking | Apache-2.0 |
| [Vitest](https://github.com/vitest-dev/vitest) | Fast unit test runner | MIT |
| [esbuild](https://github.com/evanw/esbuild) | Lambda TypeScript bundler | MIT |

---

## AI Tools Disclosure

- **Antigravity (Google Deepmind):** Used as the agentic AI coding assistant to architect the AWS Amplify Gen 2 stack, design and implement the Randomized Hopcroft-Karp constrained derangement solver and 3-tier blind dropout reassignment algorithms, build the Next.js + Cognito frontend, and author the Vitest unit test suite and documentation.
