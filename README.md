# Secret Santa, Sorted

A zero-knowledge, cross-city Christmas gift exchange application built strictly within **AWS Free Tier / Always Free** limits using **AWS Amplify Gen 2**, **Amazon Cognito**, **AWS Lambda**, **API Gateway HTTP API**, **Amazon DynamoDB**, **Amazon Bedrock**, **Amazon EventBridge Scheduler**, and **Amazon SES**.

---

## Key Features & UX

- **Midnight Snow & Warm Cream Light Themes (WCAG AA):** Persistent theme switcher defaulting to **Midnight Snow** (`#0B1530` -> `#2A1B4D` gradient, `#F5C451` gold with `#0B1530` button text, glassmorphism cards) and a **Light Mode** (`#FFF8F0` warm cream, `#D62839` festive red, `#1B5E3F` deep pine). Snowfall and confetti automatically respect `prefers-reduced-motion`.
- **Constrained Derangement Solver (`shared/engine/solver.ts`):** Randomized **Hopcroft-Karp** bipartite matching guarantees a valid draw on the first pass whenever one exists, with **Hall's Marriage Theorem** bottleneck diagnostics if constraints are impossible.
- **3-Tier Blind Late-Dropout Engine (`shared/engine/dropout.ts`):** Tier 1 Surgical Splice -> Tier 2 Minimal 2-Swap -> Tier 3 Minimum-Perturbation Min-Cost Max-Flow Re-Solve, committed atomically via DynamoDB `TransactWriteItems`.
- **Signature Interactions:**
  - **Animated Gift-Box Reveal:** Tactile Framer Motion lid animation + confetti burst (silent by default; honors `prefers-reduced-motion`) revealing the authenticated giver's assigned recipient.
  - **Blind Draw Orbit Animation:** Orbiting participant avatars during draw without any connecting lines, arrows, or pairing hints.
  - **Lightweight SVG World Map:** Glowing city pins with participant count tooltips—strictly cities only, zero pairing lines.
  - **Timezone-Aware Exchange Countdown:** Live `days : hours : minutes : seconds` countdown displaying the user's detected local timezone (`Intl.DateTimeFormat`).
  - **Interactive Wishlist:** Drag-to-reorder (`@dnd-kit`), keyboard-accessible Move Up / Move Down controls, and a **"Top Wish" star** toggle persisted to DynamoDB.
- **AI "Gift Ideas" Helper (Amazon Bedrock):** Calls `ConverseCommand` (`us.amazon.nova-micro-v1:0`) with **strict zero-PII prompts** (anonymous wishlist titles/notes + budget cap only) and an atomic **3 requests/user/UTC-day** DynamoDB rate limit (with 48h TTL and automatic token refund on transient Bedrock failures).
- **Scheduled Reminder Emails (Amazon SES + EventBridge Scheduler):** Schedules one-time **Shipping Reminder** (configurable days before deadline, default 5) and **Exchange-Day Reminder** jobs. Emails contain **zero assignment data** and include a signed one-click **Unsubscribe** link (`GET /unsubscribe?token=...`) plus an in-app opt-out toggle.
- **Private Giver-Only Budget Tracker:** Track gift price, shipping cost, and wrapping/extras against the exchange cap—strictly isolated to the authenticated giver's Cognito `sub`.

---

## Architecture

```mermaid
flowchart LR
    Browser["Next.js 14 + Tailwind CSS\n(Midnight Snow / Light Theme)"] -->|Sign Up / Sign In / JWT| Cognito["Amazon Cognito User Pool"]
    Browser -->|HTTPS + Bearer JWT| APIGW["Amazon API Gateway HTTP API\n(Cognito JWT Authorizer)"]
    Browser -->|One-Click Signed Link| APIGW
    APIGW -->|Verified JWT sub| APILambda["API Lambda\n(Draw, Dropout, Budget, Gift Ideas)"]
    APILambda -->|TransactWriteItems & TTL Rate Limit| DDB[("Amazon DynamoDB\nSingle-Table, PAY_PER_REQUEST")]
    APILambda -->|Zero-PII ConverseCommand| Bedrock["Amazon Bedrock\n(Nova Micro)"]
    APILambda -->|Create/Update One-Time Schedules| Scheduler["EventBridge Scheduler"]
    Scheduler -->|Invoke at Shipping / Exchange Day| ReminderLambda["Reminder Dispatcher Lambda"]
    ReminderLambda -->|Read Opt-Out & Write Audit Log| DDB
    ReminderLambda -->|Zero-Assignment Emails| SES["Amazon SES"]
```

---

## Environment Variables (`amplify/backend.ts` / Lambda)

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `BEDROCK_MODEL_ID` | `us.amazon.nova-micro-v1:0` | Amazon Bedrock inference profile ID for Gift Ideas |
| `SES_FROM_EMAIL` | *(empty — logs sandbox notice)* | Verified SES sender address for scheduled reminders |
| `APP_BASE_URL` | `https://secretsantasorted.local` | Frontend URL linked inside reminder emails |
| `UNSUBSCRIBE_SECRET` | Derived from AWS account/region | HMAC-SHA256 signing key for 1-click email unsubscribe links |

---

## Local Verification & Deployment

```bash
# Install dependencies (Node.js 20+ / 26 compatible)
npm install

# Run full unit & privacy test suite (21 tests)
npm test

# Type-check Lambda, Amplify backend, and Next.js frontend
npm run typecheck

# Build static production bundle (use NEXT_DIST_DIR if dev server is running)
npm run build

# Deploy backend sandbox and sync public/amplify_outputs.json
npm run ampx:sandbox
```

### AWS Amplify Hosting CI/CD
Push to `main` on GitHub and connect the repo in **AWS Amplify Console**. [amplify.yml](file:///C:/Users/Saksham%20rai/.gemini/antigravity/scratch/secret-santa-sorted/amplify.yml) runs `npx ampx pipeline-deploy`, copies `amplify_outputs.json` into `public/amplify_outputs.json`, and publishes `out/`.

---

## Open-Source Credits & Licenses

| Library | Purpose | License |
| :--- | :--- | :--- |
| [Next.js](https://github.com/vercel/next.js) | React framework & static export build | MIT |
| [React & React DOM](https://github.com/facebook/react) | UI rendering library | MIT |
| [Tailwind CSS](https://github.com/tailwindlabs/tailwindcss) | Utility-first styling & WCAG AA theme tokens | MIT |
| [Framer Motion](https://github.com/framer/motion) | Gift-box reveal & blind draw orbit animations | MIT |
| [canvas-confetti](https://github.com/catdad/canvas-confetti) | Celebratory confetti burst on match reveal | ISC |
| [@dnd-kit (core, sortable, utilities)](https://github.com/clauderic/dnd-kit) | Accessible drag-to-reorder wishlist items | MIT |
| [Lucide React](https://github.com/lucide-icons/lucide) | Crisp UI & holiday icons | ISC |
| [AWS Amplify JS & UI React](https://github.com/aws-amplify/amplify-js) | Cognito authentication & session tokens | Apache-2.0 |
| [AWS Amplify Gen 2 Backend & CDK](https://github.com/aws-amplify/amplify-backend) | IaC for Cognito, DynamoDB, Lambda, HTTP API, Bedrock, SES & Scheduler | Apache-2.0 |
| [AWS SDK v3 (DynamoDB, Bedrock Runtime, SES, Scheduler)](https://github.com/aws/aws-sdk-js-v3) | AWS service clients & transactions | Apache-2.0 |
| [TypeScript](https://github.com/microsoft/TypeScript) | Static type checking | Apache-2.0 |
| [Vitest](https://github.com/vitest-dev/vitest) | Unit & privacy-invariant test runner | MIT |
| [esbuild](https://github.com/evanw/esbuild) | Lambda TypeScript bundler | MIT |

---

## AI Tools Disclosure

- **Antigravity (Google Deepmind):** Used as the agentic AI coding assistant to design and implement the AWS Amplify Gen 2 architecture, Randomized Hopcroft-Karp solver, 3-tier blind dropout engine, Midnight Snow UI & interactive components, Bedrock/SES/Scheduler integrations, Vitest test suite, and documentation.
