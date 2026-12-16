# Storage for long videos (2 hours and more)

This is how a long video travels through Getplay and what it costs in space, time and disk. Everything marked
**built** is in the code and tested; **to provision** needs paid infrastructure and your decision (see
[DEPLOYMENT.md](DEPLOYMENT.md)); **gap** is work still to do.

Numbers come from `npm run plan:storage` (reads the real rendition ladder from `apps/api/src/media/ladder.ts`), so they
move with the product:

```bash
npm run plan:storage -- --hours 2 --width 1920 --height 1080 --source-mbps 8 --upload-mbps 10
```

## The path of one upload

1. **Apply and be approved** (built): only creators (invited, or approved by an administrator) can upload.
2. **Start** (built): `POST /uploads` checks the file type and size (`MAX_UPLOAD_MB`, default 20 GiB), the daily
   limits and the Creator pass, and opens a multipart upload in object storage under `src/`.
3. **Send the parts** (built): the browser sends parts straight to object storage with signed links, several at once,
   retrying any that fail. The API signs links in batches (`POST /uploads/:id/parts`, each good for an hour), so a
   3-hour transfer never runs out of links. A closed tab or lost connection resumes from the parts already stored.
   Files of 4 GiB or more use parts of at least 64 MiB, so even 20 GiB is far below the 10,000-part limit.
4. **Complete** (built): the API assembles the parts, the worker identifies the file with `ffprobe`, and anything that
   is not playable video fails with a clear message.
5. **Encode in pieces** (built, `CHUNKED_ENCODING`): a video of 2 minutes or more is cut into 30-second pieces on the
   `media-chunks` queue. Every media server takes pieces, so a 2-hour video (240 pieces) is ready sooner with more
   servers. The first qualities (up to 720p) come first so the video is watchable early.
6. **Publish** (built): HLS segments, thumbnails and the storyboard go to `pub/` (public and unlisted, behind the CDN)
   or `prv/` (private, signed links only).
7. **Later** (built): 1080p and above appear once the video is popular (`HD_MIN_VIEWS`; Premium creators get them at
   once), AV1 for very popular videos, and the original is deleted after `SOURCE_RETENTION_DAYS` if you set it.

## What a long video takes

Decimal GB. "Typical" is what encoders actually produce (about 75% of the ladder's ceiling, which matches the
"3.5 GB per hour of 1080p" in DEPLOYMENT.md); "ceiling" is the most the ladder can take.

| Video | Source (upload) | Upload at 10 Mb/s | First day (up to 720p) | When popular (all rungs), typical | Scratch on the media node |
| --- | --- | --- | --- | --- | --- |
| 2 h 720p, 4 Mb/s | 3.6 GB | 48 min | 3.9 GB | 3.9 GB | 8.8 GB |
| 2 h 1080p, 8 Mb/s | 7.2 GB | 96 min | 3.9 GB | 7.3 GB | 16.9 GB |
| 3 h 1080p, 8 Mb/s | 10.8 GB | 144 min | 5.9 GB | 11.0 GB | 25.3 GB |
| 4 h 1080p, 6 Mb/s | 10.8 GB | 144 min | 7.9 GB | 14.6 GB | 30.2 GB |
| 2 h 4K, 18 Mb/s | 16.2 GB | 216 min | 3.9 GB | 24.2 GB | 48.4 GB |

Things this shows:

- **The original is often the biggest file.** Keeping it doubles a 1080p video's storage. `SOURCE_RETENTION_DAYS` (for
  example 30) removes it after the video has settled; the renditions stay.
- **A new long video costs about half** of its full ladder, because the expensive rungs wait for viewers.
- **Limits.** A 3-hour 4K phone recording (about 80 GB) is over the 20 GiB limit. The estimator reports
  `refusedByUploadLimit`; the upload dialog's compression step is what lets such files in, so test it with a real long
  file before launch.

## Disk on the media node (to provision)

The worker holds the source and its pieces on local disk (`SCRATCH_DIR`) while it works.

- Plan **source + full ladder per job at once**: about 17 GB for the 2-hour 1080p case, up to about 50 GB for 4K, and
  about 60 GB at the 20 GiB limit.
- Multiply by the jobs one machine runs at once (`WORKER_CONCURRENCY`, default 2) and add 30% room.
  A media node with **250 GB of fast local NVMe** covers two 20 GiB uploads at a time. Never put scratch on the
  application server's disk or on network storage.
- Monitor free space on the scratch disk and alert below 25%; a full scratch disk fails jobs, not the site.

## Object storage layout and rules

| Prefix | Holds | Access | Rule |
| --- | --- | --- | --- |
| `src/` | originals while uploading and until retention deletes them | private | abort unfinished multipart uploads after 7 days (**built**, `storage-setup.sh`) |
| `pub/` | public and unlisted renditions, thumbnails | public through the CDN only | the only prefix the bucket policy makes readable (**built**) |
| `prv/` | private videos | signed links only, 4 hours | never public (**built**) |

To provision on top of that:

1. **Second copy.** Replicate `pub/` and `src/` to a second region or provider (or turn on bucket versioning with
   expiry of old versions after 30 days). Providers keep several copies inside one site, which does not protect against
   deleting by mistake or losing the account. Test a restore of one video, not only the database (BACKUP-AND-RECOVERY.md).
2. **CDN in front of `pub/`** with long cache lifetimes for segments (they never change) and short ones for playlists.
   Check the cache-hit ratio after launch; the origin should see only a small share of the traffic.
3. **Cost alerts** on stored terabytes and on origin egress at the provider.

## Gaps to close (in order)

1. **Per-creator storage limit.** Uploads are limited by count (Creator pass, daily limits) and by file size, but not by
   total bytes a creator may keep. Without it, one approved creator could fill the bucket. Add a byte quota on the
   channel, shown in Creator Hub, raised by Premium.
2. **Load-test a real 2-hour upload and encode** on the target servers (`npm run bench:video`), recording upload time,
   time until the first quality is watchable, and time until the whole ladder is done.
3. **More ad breaks on long videos.** Today a video gets one ad before it and one halfway (`MAX_ADS_PER_VIDEO = 2`).
   A 2-hour video can take a break about every 15 minutes without hurting viewing; this is a product decision.
4. **Cold storage for old originals** if you keep them: move `src/` objects not touched for 90 days to a cheaper
   class, where the provider offers one.
