# Video and audio ads

Getplay plays ads in its own player, before a video and halfway through long ones. Each slot is filled in this order:

1. **A local business campaign** (Ads in the app): the best pay per ad, paid by mobile money, 70% to the creator.
2. **Ad networks**, set in **Administration → Ad networks**, asked from the top down; the first ad that starts plays.
   - **Video networks** while watching, **audio networks** for podcasts and "Sound only" (a sound clip costs far
     less data than a video ad).
3. Nothing: the video starts at once.

Network ads appear only on monetised creators' videos, never on videos made for children or for Plus members, and at
most once every 4 minutes per viewer. Every network is a VAST tag played with Google's IMA SDK, so all ads look the
same: the network's own "Ad" label, countdown, "Learn more" and skip. No pop-ups, pop-unders, redirect links or
push ads, from any network.

## Networks

| Network | Video | Audio | How you are paid (Rwandan owner) |
| --- | :---: | :---: | --- |
| Google Ad Manager | yes | yes | Monthly once the balance (Ad Manager + AdSense + AdMob) passes the threshold, by bank transfer where Google offers it. Needs AdSense or AdMob linked. AdSense for video closed on 31 May 2026: Ad Manager is the way to get Google video ads |
| Adsterra | yes (VAST pre-roll) | | Twice a month: from $5 (WebMoney, Paxum), $100 (Payoneer, USDT, wire). Quick approval; check ad quality |
| InMobi | yes (VAST up to 4.1) | | Monthly by wire or Payoneer. Easier once the app is on Google Play |
| AdsWizz, Triton Digital | | yes | Audio exchanges for podcasts; by agreement once podcasts have steady listening |
| Any other VAST network or advertiser | yes | yes | As agreed |

Not usable for these slots, and why (also shown on the admin page):

- **Meta Audience Network** stopped websites and in-stream video in April 2020; it pays only inside native apps (SDK,
  bidding only). Getplay's Android app shows the site in an app window, so Meta has nothing to fill.
- **AdMob, AppLovin, Unity Ads**: native app SDKs (banners, interstitials, rewarded); no VAST tag for our player.
- **AdSense**: display ads for web pages; link it to Ad Manager instead.
- **PropellerAds, Monetag, BidVertiser, MGID**: mainly pop-unders, push and native widgets, which Getplay does not run.

## Setting up

1. Get a USD bank account with a SWIFT code, or a Payoneer account, for the networks' payouts.
2. Google: create an AdSense account, sign up for Ad Manager, create a video ad unit (and an audio one for podcasts),
   copy each VAST tag into **Administration → Ad networks** (Google Ad Manager, video or audio).
3. Add a backup video network (e.g. Adsterra) below Google.
4. Paste each network's `ads.txt` line into ads.txt, and the app lines into app-ads.txt. Put the site's address in the
   Android app's store listing so networks find `/app-ads.txt`.
5. After a month, replace the "expected pay per 1,000 ads" with the real figure from each network's report: the admin
   page then estimates earnings from the ads it counted.

The Android app registers its window with Google's SDK (WebView API for Ads): Google's ads in the app are then
treated as app inventory, which pays more. Because of that SDK, declare the advertising ID in Google Play's Data
safety form.

Revenue and costs at each growth stage: [GROWTH.md](GROWTH.md) and the planning report.
