# Secret Santa, Sorted — Sub-3-Minute Live Demo Script

**Total Runtime:** ~2:45 (fits comfortably under 3 minutes)

## 0:00 – 0:25 | Midnight Snow Theme & Cognito Sign-In
- Show the **Midnight Snow** (`#0B1530` -> `#2A1B4D`) interface with subtle snowfall, then click the header theme toggle to flash **Warm Cream Light Mode** (`#FFF8F0`, `#D62839`, `#1B5E3F`) and toggle back to Midnight Snow.
- Log in via **Amazon Cognito** and create a new exchange (`College Crew 2026`, `$60 USD`, deadline 10 days out).

## 0:25 – 0:55 | Quick Demo Seeder, World Map & Feasibility
- Click **Quick Demo Seeder (DynamoDB)** to populate 7 cross-city participants (Seattle, Austin, Chicago, NYC, Toronto, Denver) plus symmetric couple and directed last-year exclusions directly into DynamoDB.
- Point out the **SVG World Map** glowing city pins (cities & counts only—zero pairing lines), the **Timezone-Aware Countdown**, and the green **Valid Solution Verified** feasibility badge.
- Drag a wishlist item (or click Move Up/Down) and star it as your **Top Wish**, then save.

## 0:55 – 1:30 | Blind Constrained Draw & Gift-Box Reveal
- Click **Run Constrained Secret Draw** -> point out the **Blind Draw Orbit Animation** (no connecting lines or pairing hints) and the **Blind Audit Log** entry (`Draw Verified & Committed — Zero Assignments Exposed`).
- Tap the **Animated Gift Box** on your match card -> confetti bursts silently and reveals ONLY your assigned giftee, their shipping address, and Top Wish item.

## 1:30 – 2:15 | Bedrock AI Gift Ideas & Private Budget Tracker
- Click **Gift Ideas** -> show 5 budget-aware suggestions from **Amazon Bedrock (`us.amazon.nova-micro-v1:0`)** and the `2/3 left today` DynamoDB rate-limit counter, noting zero PII was sent in the prompt.
- Enter gift, shipping, and wrapping costs in the **Private Giver Budget Tracker** and save, highlighting that neither the organizer nor the recipient can view it.

## 2:15 – 2:45 | Blind Late-Dropout Recovery
- In the Participants roster, click **Drop Out** on a participant (e.g., Maya Lin).
- Show the anonymized toast (`Dropout handled silently: 1 Santa(s) reassigned without exposing any matches`) and the new `BLIND_DROPOUT_RESOLVED` entry in the **Blind Audit Log**—proving late dropouts recover cleanly without spoiling the exchange.
