# n8n-nodes-kreatix

n8n community nodes for [Kreatix](https://kreatix.app), a social media scheduler for people who run many accounts and want to run them like one. With them a workflow can schedule posts to Instagram, TikTok, YouTube, Facebook, X, LinkedIn, Pinterest, Bluesky, Telegram, Discord, Mastodon, Slack, Dev.to, Hashnode and WordPress, upload videos, read channels and stats, and start when a post is published or fails.

[n8n](https://n8n.io/) is a workflow automation tool with a [fair-code licence](https://docs.n8n.io/sustainable-use-license/).

- [Installation](#installation)
- [Credentials](#credentials)
- [Kreatix node](#kreatix-node)
- [Kreatix Trigger node](#kreatix-trigger-node)
- [Templates](#templates)
- [Compatibility](#compatibility)
- [Development](#development)

## Installation

Follow the [community node installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) in the n8n documentation. The package name is `n8n-nodes-kreatix`.

## Credentials

1. In Kreatix open **Settings > Agent** (https://kreatix.app/settings/agent) and make an API key. It starts with `kx_live_`.
2. In n8n add a **Kreatix API** credential and paste the key.

n8n tests the credential with `GET https://api.kreatix.cc/api/v1/me`. The key is sent as `Authorization: Bearer <key>`.

## Kreatix node

| Resource | Operation | What it does |
| --- | --- | --- |
| Channel | Get Many | Lists the connected social accounts. Optional platform filter. One item per channel. |
| Group | Get Many | Lists the channel groups and the channels in each. One item per group. |
| Media | Upload Video | Puts a video from an input binary field (Google Drive, Dropbox, a form upload) into Kreatix and returns its `media_url` for Post > Create. Up to 500 MB: .mp4, .mov, .m4v or .webm. The file goes straight to Kreatix storage in one PUT. |
| Post | Create | Publishes a post now or schedules it, on chosen channels or on a group. |
| Post | Get Many | Lists upcoming, recent, published or failed posts, up to 100. One item per post. |
| Post | Reschedule | Moves a scheduled post to another time. |
| Post | Cancel | Cancels a scheduled post. |
| Statistic | Get | Reads totals, per platform and per channel numbers and the top posts for today, yesterday, 7, 30 or 90 days. |

### Creating a post

| Field | Notes |
| --- | --- |
| Post To | **Channels** (pick from a list loaded from your account) or **Group**. |
| Caption | The text of the post. Needed when there is no video. |
| Media URL | A video in Kreatix (the `media_url` from Media > Upload Video or of a post from Get Many), or a link to your own public YouTube, TikTok, Instagram or Facebook post, which Kreatix imports. Leave it empty for a text post. Only Facebook, LinkedIn and X take text on its own. |
| When to Publish | **Now** or **At a Set Time**. |
| Publish At | A time without a UTC offset is read in the time zone of the workflow. The node sends it to Kreatix as ISO 8601 with an offset, for example `2026-12-05T18:00:00+03:00`. |
| Dry Run | Kreatix runs every check and answers what it would schedule, but writes nothing. |

Additional fields: Allow Duplicate, Cover URL, First Comment, First Comment Delay (1 to 120 minutes), Likes Comment and Likes Comment Threshold (a comment added once the post has that many likes, on X, Bluesky and YouTube; checked every 6 hours for 3 days), Repeat Every (day, week, 2 weeks, month), Repeat Until, TikTok Music Confirmed, TikTok Privacy, YouTube Privacy, YouTube Title.

When a TikTok channel is targeted, add **TikTok Privacy** and turn on **TikTok Music Confirmed**. TikTok requires both and Kreatix refuses the post without them.

The node returns the answer of the API as it is: `scheduled` lists the posts that were made (with their `post_id`) and `failed` lists the channels that were refused, each with the reason. When Kreatix refuses the whole call, the node fails with the message Kreatix gave.

The node can also be used as a tool by an n8n AI agent.

## Kreatix Trigger node

Starts the workflow when a post is published (`post.published`), fails (`post.failed`), or both. You can limit it to chosen channels.

How it works:

- When the workflow is activated, the node registers a webhook in Kreatix (`POST /webhooks`) with the n8n webhook address and keeps the webhook ID and its secret in the workflow. When the workflow is deactivated, it deletes the webhook (`DELETE /webhooks/{id}`).
- Every call is checked before the workflow runs. The node recomputes the `X-Kreatix-Signature` header (`t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">`) with the stored secret. A call with a wrong signature, or with a timestamp more than five minutes away from now, is answered with 401 and dropped.
- Kreatix only sends webhooks to public `https` addresses. A local n8n needs a tunnel and the `WEBHOOK_URL` setting.

Output, one item per event:

```json
{
  "id": "evt_0123456789abcdef01234567",
  "event": "post.published",
  "created_at": "2026-12-03T10:00:05.000Z",
  "data": {
    "post_id": 10033,
    "channel_id": 7,
    "platform": "tiktok",
    "channel": "yourhandle",
    "status": "published",
    "scheduled_at": "2026-12-03T10:00:00.000Z",
    "published_at": "2026-12-03T10:00:04.000Z",
    "post_url": "https://www.tiktok.com/@yourhandle/video/1",
    "caption": "Caption of the post",
    "media_url": "https://...",
    "error": null
  }
}
```

## Templates

Five workflows to import are in [`templates/`](templates/README.md):

1. New video in a Google Drive folder, uploaded to Kreatix, to TikTok, Reels and Shorts at the next full hour
2. RSS item to a LinkedIn and X text post
3. Published post to a Slack message with the link
4. Failed post to an email alert
5. Google Sheet row (caption, video link, time) to a scheduled post

In n8n choose **Import from File** in the workflow menu and pick one of the JSON files.

## Compatibility

Built and type checked against `n8n-workflow` 3.4.1. Needs Node.js 20.15 or newer. The package has no runtime dependencies.

## Development

```bash
npm install
npm run build   # tsc, then copies the icons and codex files into dist/
npm test        # node --test on the files in test/ (needs the build)
```

The tests cover the package layout, the webhook signature check, the time zone handling, the calls each operation makes (against a stand-in for the API) and the templates.

The code passes the n8n community node lint (`n8n-node lint` from `@n8n/node-cli` 1.4.1 with the config of the [n8n-nodes-starter](https://github.com/n8n-io/n8n-nodes-starter)). To run it again, add `@n8n/node-cli` and `eslint` as dev dependencies and copy `eslint.config.mjs` from the starter.

To try the nodes in a local n8n, follow [Run your node locally](https://docs.n8n.io/integrations/creating-nodes/test/run-node-locally/).

## Licence

[MIT](LICENSE)
