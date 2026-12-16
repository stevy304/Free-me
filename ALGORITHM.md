# How Getplay recommends videos

This page describes the whole recommendation system: what it uses, how it decides, and how it keeps working at
100 million viewers. The code is in `apps/api/src/recommend/` (For you), `apps/api/src/catalog/next.controller.ts`
(Up next) and `apps/api/src/catalog/trending.ts` (Trending).

## Principles

1. **Watching well beats clicking.** A video is good when people watch most of it and react well, not when many
   people open it. A misleading thumbnail gets clicks and loses viewers in seconds, so it does not rise.
2. **Every card says why it is there** ("Because you watched…", "From a Space you follow", "More Music",
   "New on Getplay"). Nothing is recommended for a reason we would not show.
3. **The viewer is in charge.** "Not for me" hides a video and lowers its Space and topic. Removing a video from
   History, or clearing it, removes its influence. Settings → Recommendations turns history-based picks off; then
   only picked topics and followed Spaces count.
4. **New creators get a fair chance.** Some places in every feed are kept for new uploads with almost no views, so
   the platform can learn whether people like them. Without this, only the already-famous would ever be seen.
5. **Variety.** A Space appears at most once in any 4 cards in a row, and a topic at most twice in any 5.
6. **Privacy.** "People who watched this also watched" only uses counts shared by at least 3 people, so nobody's own
   history can be read from it. Visitors who are not signed in get the same feed as every other visitor.

## The three stages

```
                       every 5 min (worker)                          per request (API)
 Video, VideoDailyStat ───────────────────▶ feature store  ──┐
 WatchHistory, Like    ── every 10 min ───▶ related lists  ──┼─▶ 1. candidates (≈ 300–600)
                                                              │   2. score each against the viewer's taste
 viewer's history,     ── on first request ▶ taste profile ──┘   3. arrange (mix, new-creator places, hidden out)
 likes, follows, topics   (kept 30 min)                              → 120 ranked videos, kept 10 min, 5 pages of 24
```

### 1. Signals, prepared ahead (`recommend/signals.ts`, worker job `rec-signals`, every 5 minutes)

For each video in the active catalogue (published in the last 90 days or watched in the last 7, up to
`REC_ACTIVE_MAX`, default 200,000, most watched first), the worker stores its features in Redis:

| Feature | How |
| --- | --- |
| **Quality** (0–1) | 65% how much of it people watch (watch time ÷ (views × length)), 35% likes vs "Not for me". Both start from a prior worth 5 views (35% watched, even reactions), so one viewer cannot make a new video look perfect or terrible |
| Momentum | Views in the last two days (`VideoDailyStat`) |
| Topic, Space, tags, language, country, length, age | From the video and its Space |

It also builds **pools**, ready-made lists of the best 500 videos by:

- **topic** (`2 × quality + 0.8 × log10(1 + views in 2 days) + freshness`, freshness halving in about 10 days);
- **trending**, everywhere and per country (views in the last two days);
- **fresh** (the last 7 days, videos still in their first-chance test boosted: where new creators are found);
- **best ever** (`quality × log10(10 + views)`);
- **Moments**, overall and per topic.

Pools are written under a temporary name and renamed, so a request never sees a half-built list.

### 2. Related videos, prepared ahead (`recommend/related.ts`, job `rec-related`, every 10 minutes)

"People who watched this also watched": among the latest 500 signed-in viewers of a video, how many watched each
other video (at least 3 of them). The worker prepares it for the most watched videos and keeps it 12 hours. A video
nobody prepared is computed once on first use and kept, with simultaneous requests waiting for the same computation.

### 3. The viewer's taste (`recommend/profile.ts`, kept 30 minutes)

From their last 200 videos (including positions saved seconds ago, still in Redis):

- each watch counts by **how much of it they watched** (finished = 1, 5% = 0.05) times **how recently**
  (`e^(−days/30)`), towards its topic, its Space and its tags;
- a **Spark** (like) adds to the topic (1) and Space (1.5); **"Not for me"** hides the video and lowers the Space
  (fully after twice) and topic;
- **picked topics** and **followed Spaces** always count;
- the last 10 videos watched at least 30% become **seeds** for related candidates.

Each map is scaled so the strongest is 1. A like, a follow, new topics, the setting, or clearing History forgets the
cached taste, so the next feed reflects it.

### 4. Candidates (`recommend/for-you.ts`)

| Source | How many |
| --- | --- |
| Related to each seed (most recent seeds count most) | up to 8 × 50 |
| The viewer's top 6 topics (and picked ones) | 60 each |
| Followed Spaces, last 30 days | 40 |
| Trending everywhere / in the viewer's country | 80 / 40 |
| Fresh uploads | 60 |
| Best ever | 60 |

No source scans the catalogue: they are Redis reads plus one small indexed query.

### 5. Score (`recommend/rank.ts → score`)

Every part is bounded, so no single signal can take over (a viral video cannot push your interests aside):

| Part | Weight | Value |
| --- | ---: | --- |
| Related to something you watched | 3.0 | 0–1 (co-watchers ÷ the most, × seed recency) |
| Followed Space / your affinity to the Space | 1.6 / 2.2 | 0–1 |
| Your affinity to the topic / you picked it | 1.8 / 0.8 | 0–1 |
| Shared tags | 1.0 | 0–1 |
| Quality | 1.6 | 0–1 |
| Momentum | 0.7 | `log10(1 + views in 2 days) / 3`, at most 1 |
| Freshness | 1.0 | `e^(−days/7)` |
| Your language / country | 0.4 / 0.3 | 0 or 1 |
| "Not for me" Space / topic | −2.5 / −1.0 | 0–1 |
| Finished / started (it is in Continue watching) | −5 / −1.5 | |
| Shown to you and not opened | −0.8 each, up to 3 | from the last 2 days |
| Variety | +0–0.3 | the same within an hour, so pages stay put |

The **reason** shown is the biggest personal part (related, followed Space, topic) when it is strong enough, else
what the video has going for it (watched a lot now, new, viewers watch it to the end).

### 6. Arrange (`recommend/rank.ts → arrange`)

Highest score first, then:

- a Space at most once in any 4 in a row, a topic at most twice in any 5;
- every 6th place goes to the best video still in its **first-chance test** (under 7 days, its card seen by fewer than 150 people) not yet placed. Every new video gets this test audience, whoever made it;
- after its test, a video under 14 days old that people watched well (quality above 0.45, the most at 0.8) gets up to +1.5 (`W.proven`) and is shown as trending; one they mostly skipped gets nothing extra;
- hidden videos ("Not for me") are left out;
- the final page is checked against the database, so a video made private or removed since is never shown.

The 120 ranked videos are kept 10 minutes (2 for visitors) so pages do not reshuffle while scrolling.

## Up next and Trending

- **Up next** (`catalog/next.controller.ts`) scores videos for "after this one": same Space +3, shared tags up to
  +6, same topic +2, watched by the same people up to +4 (the prepared related list), your topics +1, then
  popularity and freshness; finished videos sink. At most 2 from one Space in any 4.
- **Trending** (`catalog/trending.ts`): videos of the last 30 days by views in the last two days; per country when
  it has enough local creators.

## Cost at scale

| Per "For you" request | Cost |
| --- | --- |
| Taste | one Redis read (rebuilt at most every 30 minutes: 4 small indexed queries) |
| Candidates | ~15 Redis reads, one indexed query (followed Spaces) |
| Features | one Redis pipeline for a few hundred videos |
| Ranking | in memory, about a millisecond for 600 candidates |
| Cards | one primary-key query for 24 videos |

The ranked list is kept per viewer for 10 minutes, so scrolling does not repeat any of this. The heavy work (quality,
pools, related lists) happens in the worker, once for everyone, and grows with the number of videos people watch,
not with the number of viewers.

## Self-tuning (`recommend/tune.ts`, worker job `rec-tune`, once a day)

The weights in the table above are where the feed starts. From there it tunes itself from what people watch:

1. **Record.** For a sample of signed-in viewers (`REC_SAMPLE_PERCENT`, 20% by default), every "For you" card shown is
   kept in `RecSample` with its parts before weighting (the 17 numbers in the table) and the weights that ranked it.
   Written after the page is sent, so it never slows the feed down. Kept 60 days.
2. **Label.** Two days later each card gets its outcome from the watch history: opened, and **watched past half**
   (or finished).
3. **Learn.** With no test running and at least `REC_TUNE_MIN_SAMPLES` labelled cards (50,000) from the last 30 days,
   a logistic regression learns how much each part raises the chance a card is watched past half. The result is
   turned into weights with guard rails: parts that lower a score stay subtracted, the total stays the same as the
   hand-set total, each weight stays between 0.25× and 3× its hand-set value, a part that never varied keeps its weight,
   and the new weights move only **halfway** from the live ones. If they are within 5% of the live ones, nothing starts.
4. **Test (A/B).** The new weights go to half of the signed-in viewers (a different half for every test); the other
   half keep the live weights. Visitors always get the live weights.
5. **Decide.** Every night the two halves are compared on cards watched past half per card shown (two-proportion
   z-test). After `REC_TEST_DAYS` (7) with at least 2,000 cards in each half, the new weights become **live** when they
   win with 95% confidence. They are **retired** at once if they clearly lose, or after three times `REC_TEST_DAYS`
   without a clear result. Then learning starts again from the live weights.

What is never learned: the first-chance test for new videos, the variety rules, "Not for me", hidden videos and the
final check against the database (`arrange`). Learning can change how much a signal counts, never these rules.

Administration → Recommendations shows the cards recorded, the stage, the test running (both halves, the difference
and its confidence), the hand-set, live and testing weights side by side, and past tests. **Run now** runs the nightly
job at once; **Back to hand-set** stops any test and retires the learned weights. Both are in the audit log.
`REC_TUNING=off` stops recording and learning (the hand-set or last live weights stay in use).

## What could come later

1. **Feed performance report.** `GET /admin/recommendations/report?days=` shows click-through rate and watch seconds
   per impression by source, by "For you" reason and by position (impressions from `apps/web/src/lib/reach.ts`).
2. **Embeddings.** At large scale, replace "related" counts with learned video and viewer vectors (two-tower
   model) served from a nearest-neighbour index. The candidate → score → arrange shape stays the same.
