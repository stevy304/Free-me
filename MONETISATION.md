# How Getplay makes money, and how creators are paid

> **Internal.** How revenue is divided (creators' shares, what pays for what) is for the team, not for users: the app
> shows people what they get (quality, uploads, live streaming, badges), never where the money goes. Keep this
> repository private if these numbers should stay confidential.

**How the app presents plans.** Two groups of three on `/plans`: *For viewers* (Free, Plus, Family & TV) and *For
creators* (Starter, Creator pass, Pro). Businesses advertise and get verified in Ad Studio.

## Plans

Watching is free. Plans are **paid ahead** (mobile money cannot renew by itself), for 1, 3, 6 or 12 months (the Creator pass for 1 or 2 years), with MTN MoMo, Airtel Money, a card (Flutterwave) or by hand. Paying early adds the time to the end, and a reminder email goes out three days before a plan ends. Prices are in US cents, with a price per country where incomes differ. The defaults below are set in ENVIRONMENT.md and can be changed by administrators in Administration → Money.

| Plan | Rwanda (VAT included) | Elsewhere | For | Includes |
| --- | --- | --- | --- | --- |
| **Free** | 0 | 0 | Everyone | Everything, with short ads, up to 720p; 3 uploads to try creating |
| **Creator pass** | about RWF 2,900 a year | $2 a year | New creators | Up to 50 uploads in any 365 days; videos stay online if it ends |
| **Plus** | RWF 2,500 a month | $3 | Viewers | No ads, every quality; half goes to the creators they watch |
| **Family & TV** | RWF 9,000 a month | $12 | Homes | Plus for up to 4 people (the holder adds members by email) |
| **Pro** (Premium) | RWF 6,000 a month | $10 | Creators | Gold Premium badge, ad earnings, Live, unlimited uploads, Plus included |
| **Ad funds** | from $7 | from $7 | Businesses | Spent at $1 per 1,000 views as the ad is shown (`AD_MIN_BUDGET_USD_CENTS`, `AD_CPM_USD_CENTS`); any Space can advertise, every ad is reviewed |
| **Verified business** | $10 a year | $10 a year | Businesses | Teal Verified badge; no other Space can use the name. Checked by an administrator first, paid after approval (`VERIFICATION_PRICE_USD_CENTS`) |

**Round prices.** Mobile money charges in francs are rounded to the nearest RWF 100 (RWF 2,494 becomes 2,500), the same on the page and in the charge.

**Members pay creators too.** Plus and Family members see no ads, so creators would earn nothing from them. Each day, `SUBSCRIPTION_CREATOR_SHARE_PERCENT` (50%) of the Plus and Family money of that day (each payment spread over the days it pays for) is shared between monetised Spaces by the watch time members gave their videos that day. It appears in Creator Hub as "Plus and Family members' share". The share is of what members pay, VAT included: lower the percentage if you want to share the amount after VAT (for example 42% of the price is about 50% after 18% VAT).

**Prices in Rwanda.** The defaults compare with what people already pay: Canal+ from RWF 5,000 a month, Netflix Mobile about $3. A Plus member who watches 30 minutes a day would bring only about $0.06 a month in ads, so RWF 2,500 is far more than ads earn from them. Check exchange rates (`MOMO_RATE_PER_USD`) and the country prices every few months.

Getplay has two sources of income, both paid up front with MTN MoMo or a card. Prices are the operator's to change (ENVIRONMENT.md → Payments).

| Income | Price | Who pays | What they get |
| --- | --- | --- | --- |
| **Premium** | $10 a month (3, 6 and 12 months too) | Viewers and creators | The gold **Premium badge** next to their name, the Creator pass, monetisation (earning from ads), Live Studio, the Premium dashboard |
| **Creator pass** | $2 a year (2 years too) | Creators | Uploading after the free uploads (3 per Space by default), up to 50 a year. Pays for encoding and storage |
| **Video ads** | $3 a day, at $1 per 1,000 views (up to 3,000 views a day) | Businesses | A 5–90 second video ad playing before videos of monetised creators, in the countries they choose, with a "Visit" button; uploaded and run from **Ad Studio** (`/studio/ads`, part of Premium), with results (shown, visits, rate) there. Ad videos are kept apart from the Space's videos and never appear in feeds or search. Viewers see the ad full-frame before the video starts, with a small *Sponsored* label, the business card with *Visit*, and *Skip* after 5 seconds; the video does not start until the ad is known (at most 1.5 seconds). Each campaign is reviewed by an administrator before it runs |

## Creator pass

Every Space can upload **3 videos free** (`CREATOR_FREE_VIDEOS`), so anyone can try Getplay before paying. After that, uploading needs the **Creator pass**, $2 a **year** (`CREATOR_PASS_PRICE_USD_CENTS`), for up to 50 uploads in any 365 days (`CREATOR_PASS_VIDEOS_PER_YEAR`; deleting a video frees its place). Pro (Premium) includes it, with no limit.

- **Only new uploads need it.** Managing videos, earnings, removal notices and counter-notices in Creator Hub stays free. Published videos stay online when a pass ends: viewers and the creator's audience never lose them. Removing videos because a creator stopped paying would hurt viewers and Getplay's reputation more than it saves.
- **Deleting a draft does not give a free upload back** (`Channel.uploadCount` counts uploads ever started).
- **Creators you invite** at launch: Administration → Money → *Give Creator pass* (by email), so the first creators are not asked to pay before there is an audience.
- **Where the money goes**: think of half (about $1) as the encoding budget (CPU now, a rented NVIDIA GPU later, see DEPLOYMENT.md) and half as storage.

## Badges

| Badge | Looks | Means | How to get it |
| --- | --- | --- | --- |
| **Premium** | Gold seal with a star | The owner is a Premium member | $10 a month (Premium) |
| **Verified** | Teal seal with a tick | Getplay checked who runs this Space | Only an administrator sets it (Administration → Money → verification), after checking identity |

They look different on purpose. A badge anyone can buy must never be mistaken for a checked identity: otherwise someone could pay $10 and pass as a bank, a ministry or a famous artist.

## The rules for ads

- **Priced per 1,000 views.** A campaign is still bought in days ($3 each), but each day buys a set number of views: $3 ÷ $1 per 1,000 = 3,000. The campaign gets at most that many views each UTC day, and never more than its budget in total, so a few campaigns cannot take every ad slot for a flat fee. Views not delivered in the days bought keep running for as many days again (the make-good period). Both prices are the operator's to change (`AD_PRICE_PER_DAY_USD_CENTS`, `AD_CPM_USD_CENTS`, or Administration → Money).
- Campaigns created before per-view pricing keep the old rule (paid per day, no view limit).

- **Joining monetisation works like YouTube's Partner Programme.** A Space needs:
  - **1,000 followers**;
  - and either **4,000 watch hours in the last 12 months** or **10 million Moments views in the last 90 days**;
  - no video removed in the last 90 days;
  - and, unlike YouTube, a **Premium** membership.

  Administrators can change these minimums: `MONETISE_MIN_FOLLOWERS`, `MONETISE_MIN_WATCH_HOURS`,
  `MONETISE_MIN_MOMENT_VIEWS`. A minimum of 0 turns that requirement off.
- Ads before and during a video play **only on videos of monetised creators**.
- **At most 2 ads per video**: one before it, and one halfway through videos of 8 minutes or more.
- **Ads between Moments** (like ads between Shorts): one after every 6 Moments, for viewers without Plus. Viewers skip
  by scrolling on. Only campaigns not aimed at particular videos or Spaces play there.
- Viewers can skip after 5 seconds. A viewer is counted once per ad and video every 30 minutes, so creators cannot inflate their share by replaying.

## Valid views

Only valid views and watch time count, for earnings and for joining monetisation. A view needs real playback, checked by
the server's own clock. Views from automated browsers and scripts, and floods from one network or one account, are
recorded as "not valid" instead. Creators see that number in their statistics. Details are in SECURITY.md, under
"Views and watch time".

## Rights holders earning from copies

When a verified rights holder chooses **earn** for a work (RIGHTS.md), copies of it are published with ads, even if
their uploader does not earn. The creators' share of those ads goes to the rights holder, not the uploader.

## How the ad money is shared

From the UTC earning day **2026-11-14**, long-video ad revenue is divided **70 / 20 / 10**:

- **70% creator pool**, allocated separately for each paid campaign to eligible hosts by delivered ad impressions;
- **20% platform operations**;
- **10% reinvestment/reserve**, inside Getplay's retained 30%, not an additional creator deduction.

Moments receives **60% of earned Moments advertising revenue**, allocated to eligible creators by their Moments views. Getplay retains 40%. For each campaign, its earned revenue is divided between placements by that campaign's delivered impressions. Free house ads cannot dilute either paid pool. Revenue is capped at the campaign's funded budget.

Earning days before 2026-11-14 retain 60/30/10 for long videos and 45% for Moments; the split is recorded with every ledger entry. Already settled days are not rewritten. The dated policy is in `packages/shared/src/ad-economics.ts`.

For CPM campaigns, only delivered impressions generate revenue. Undelivered prepaid funds remain unspent liabilities even after the delivery window ends; refund or make-good arrangements currently require operator review. There is no automated refund feature in this change. Older per-day campaigns keep their time-based accounting.

The denominator is earned media revenue in USD cents, not the whole advertiser deposit. Getplay bears provider collection costs from its retained share. Statutory taxes and payout charges depend on the configured payment/payout terms; do not advertise a tax treatment or fee waiver that is not implemented. Rounding uses integer minor units and may leave small remainders.

## Sparks and the community pool

Every account gets **100 Sparks a month** (Premium: **500**), renewed on the 1st (UTC); unused Sparks do not roll over. The Spark button on a video spends one (pressing it again gives it back); the video menu's **Send Sparks** sends 5, 10 or 20. One account can give one Space at most **20** a month, and never its own. Sparks are not sold yet: buying Sparks is a later step, after a legal check (stored value and mobile money rules).

Money that does not come from Getplay's own ads, such as a month's **AdSense** earnings or a sponsor, is shared through the **community pool**: an administrator enters the amount in Administration → Money → Community pool once the month is over, previews the split, then shares it. **55%** goes to monetised creators, split **60%** by watch time, **25%** by valid Sparks and **15%** by valid views of that month (a measure nobody has passes its weight to the others). A Spark is valid only if the giver's account was at least 7 days old, active, watched at least 30 seconds of the video (or finished it), and is not the creator; at most 20 from one account to one Space count. Each month and source is shared once, and each creator's ledger shows the hours, Sparks and views behind the amount. All numbers are settings (`SPARKS_*`, `COMMUNITY_POOL_*` in ENVIRONMENT.md).

## Launch pricing and profitability

Default starting budget: **$2 total**, no daily minimum. Default CPM: **$1 per 1,000 ad impressions**, including impressions subsequently skipped. These are pilot hypotheses, not independently verified Rwanda market prices. Existing saved admin settings and environment values take precedence. The UI uses the configured payment conversion rate for local-currency estimates; it does not invent a live exchange rate.

`AD_COST_PER_1000_USD_CENTS` must include delivery of all viewing (including unfilled viewing), storage, encoding, payout costs, moderation, support and allocated fixed costs **per 1,000 paid ad impressions**. Do not enter only the cost of serving the ad file. Unset costs display `UNVERIFIED_COSTS` in Administration → Money.

New-campaign effective CPM is the greater of the configured price and:

`ceil(total allocated cost per 1,000 / (30% retained - collection fee rate - target remainder rate))`.

The default 6% collection allowance is an assumption, not a provider quotation. The default 10% target remainder includes reserves; it is not a guaranteed distributable profit. With 14 cents allocated cost, 6% collection fees and a 10% target remainder, the floor is $1. With 50 cents cost, it becomes $3.58. Existing prepaid campaigns keep their rate. Top-ups and unpaid drafts at a rate below the current price must be replaced with a new campaign; old rates cannot be extended indefinitely.

The admin cost model reports unknown costs honestly and shows a floor once costs are supplied. It cannot prove profit without accurate cost attribution, actual fill, payment fees and refund/tax accounting. See [the market analysis and launch plan](docs/ADVERTISING_LAUNCH.md).

**Prices per country.** $10 a month is a lot in many countries. `PREMIUM_PRICE_BY_COUNTRY` (or Administration → Money → Prices) sets a lower price where the viewer's profile country is listed, e.g. `RW=300` for $3 in Rwanda. A profile country can be changed, so keep regional prices modest. Paying by MoMo in RWF needs a Rwandan number, which limits misuse.

Premium is the steadier income: 1,000 members bring $10,000 a month. That pays for servers and video delivery long before ads reach volume. It also makes monetisation self-selecting: a creator who earns more than $10 a month from ads gains from joining.

**Are legacy $3-a-day campaigns and $1 CPM right?** Treat both as pilot hypotheses. Measure valid impressions and advertiser outcomes before changing them. A paid day buys *up to* its views (3,000 by default); it does not guarantee them unless the campaign terms explicitly say so. As the audience grows, raise the price per 1,000 views towards market rates: delivery costs money for every view, and a flat daily price with unlimited views would sell ads for less than they cost to show.

The Monetisation tab in Creator Hub discloses the current creator percentages and shows estimated and settled earnings.


## Payout pilot setup

Set `PAYOUT_RWF_PER_USD` to the operator's outgoing whole-RWF-per-USD rate and `PAYOUT_FEE_RWF` to the creator's fixed RWF payout fee. Without a rate, account review works but withdrawal previews stay closed. The preview expires after ten minutes, and its rate and fee are recorded on the request. A changed balance or account requires a new preview. Existing requests retain their destination and can still be manually settled.

Creators save their own-name Rwanda MTN wallet in Creator Hub. An administrator checks ownership outside the app and records the check reference before approving. This review does not perform government-ID verification or replace a payment provider's business onboarding.

`FLW_PAYOUT_TEST_KEY` enables the isolated Flutterwave v3 transfer sandbox. It accepts TEST keys only. Test results never settle creator requests or move ledger balances. Server IP approval and test wallet funding may be required by the provider. The panel keeps the reference on a timeout. Check the provider dashboard before starting another test.

Live automated transfers, additional countries, tips, memberships and brand commissions require separate implementation and commercial arrangements. Market sources and pilot measures are in [the creator pilot analysis](docs/CREATOR_PILOT.md).


## Free or paid Space

Each creator chooses how their Space earns (Creator Hub → Money → How your Space earns). It is one or the other:

- **Free** (default): everyone watches everything. The Space earns from the community pool (watch time, Sparks and views), ads on long videos and the Plus share, once it joins the programme.
- **Paid**: the creator sets a monthly membership price ($0.50 to $50) and marks long videos **Members only** in their details. Moments always stay free, so new people still find the Space. Viewers pay for 1, 3 or 12 months at once by MoMo, Airtel Money, card or manual payment; there is no automatic renewal. The money goes to the creator's balance, less `MEMBERSHIP_FEE_BPS` (0 by default, so all of it), recorded on each payment. Like audience support, it is **pending** until an administrator checks the settlement (Administration → Money → Audience support, which lists memberships too), then available to withdraw.

A paid Space needs a reviewed payout account. Making a Space paid takes it out of the community pool and the ad share (it can join again after switching back to free). Switching back to free makes every members-only video free for everyone.

Members-only videos keep their media private (signed links): only members and the owner can play them. They are listed on the Space page (Members only tab) with their picture, not in feeds or search. Non-members see the watch page with a Join button instead of the player.

## One-time audience support pilot

A creator with a reviewed Rwanda payout account can opt in on their Space or in Creator Hub → Money. Support is separate from advertising eligibility and does not require Premium. Editing payout details suspends new contributions until review; existing paid funds remain in the ledger.

Viewers sign in and choose $1, $3, $5, $10 or $20, with the actual collection currency shown before payment. Checkout uses the existing configured MTN MoMo, Flutterwave or manual collection method. The pilot takes zero platform commission: the operator absorbs collection costs and must confirm this is affordable before enabling the pilot. This is a pilot policy, not a permanent pricing promise. Advertising follows the dated creator-first policy above. Free Sparks never create money.

Payment verification adds the contribution to **Pending settlement**, once. Administration → Money → Audience support lists received payments. An administrator checks the provider settlement and disputes before selecting **Settlement checked · clear funds**. Clearance moves the same money to **Available**, once, without increasing lifetime earnings again. Withdrawal uses the existing reviewed account and signed RWF preview.

`POST /support/:handle` requires a UUID `requestId`; retries must reuse that ID and the original amount, recipient, method and phone. A changed payment needs a new ID. The browser retains the ID across reloads in the same tab and resumes pending payments. A failed payment may be retried as a new request. Never automatically retry a timed-out checkout with a fresh ID.

Refunds and chargebacks are not automated in this phase. Leave disputed contributions pending; handle any refund with the collection provider and reconcile its pending ledger before clearing funds. Provider refunds do not automatically remove earnings in Getplay. Do not clear disputed funds or launch an unattended collection service with this manual pilot. Recurring creator memberships and sponsorship booking are future work.

Collection references for audience support are stored before sending a provider request. A lost or uncertain response stays pending and is checked with that reference rather than starting a second prompt. If the provider never received it, it eventually expires under the existing payment timeout policy; review uncertain transactions with the provider before asking a viewer to pay again. Flutterwave verification must also return the expected transaction reference. See the providers’ [MTN flow](https://momodeveloper.mtn.co.rw/content/html_widgets/aqnil.html) and [Flutterwave verification](https://developer.flutterwave.com/docs/transaction-verification) documentation.

## Ad funds

A business adds funds to an ad (at least $7) and chooses how many days to spread the views over (7 by default). The
ad is shown up to `funds ÷ days` worth of views a day at $1 per 1,000 views; funds not spent in those days keep being
spent for up to twice as long, and at least 30 days from the start. Advertising no longer needs Premium. For reference,
YouTube's creators in Rwanda and the region earn roughly $0.30-1.50 per 1,000 views of long videos, and almost nothing
on Shorts; $1 per 1,000 ad views is in line with that, and Moments carry no ads.

## Verified business

1. In Ad Studio the business sends its registered name, RDB registration or tax number, a phone number and website.
2. An administrator checks them outside the app (RDB, a call) and approves or rejects with a reason (Administration → Money).
3. Approved, the business pays for a year; the teal Verified badge turns on. No other Space can then use that name,
   and the business can only change its name through Getplay.
4. After a year the badge goes; the approval stays, so renewing needs no new check.
