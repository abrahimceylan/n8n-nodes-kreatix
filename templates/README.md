# Workflow templates

Five n8n workflows that use the Kreatix nodes. To use one: install `n8n-nodes-kreatix`, choose **Import from File** in the n8n workflow menu, pick the JSON file, then add your credentials and fill in the fields named below. Each workflow has a note on the canvas with the same steps.

## 1. New Google Drive video to TikTok, Reels and Shorts

File: `1-google-drive-video-to-tiktok-reels-shorts.json`

Google Drive Trigger (new file in one folder) > Filter (video files only) > Google Drive: Download > Kreatix: Upload Video > Kreatix: Create Post.

The video is copied into Kreatix (Media > Upload Video, up to 500 MB), then goes to one Kreatix group at the next full hour. The file name without its extension becomes the caption and the YouTube title. TikTok Privacy is set to Everyone and TikTok Music Confirmed is on.

Set up: add your Google Drive credentials to the trigger and the download node, pick the folder, add your Kreatix API key to both Kreatix nodes, and pick the group that holds your TikTok, Instagram and YouTube channels. The folder can stay private: n8n downloads the file with your Google login.

## 2. RSS item to LinkedIn and X

File: `2-rss-to-linkedin-and-x.json`

RSS Feed Trigger (checked every hour) > Kreatix: Create Post.

Each new feed item goes out now as a text post: the title, cut at 240 characters so it fits on X, then the link.

Set up: put in the feed address and pick your LinkedIn and X channels. Text posts work on Facebook, LinkedIn and X only.

## 3. Published post to Slack

File: `3-post-published-to-slack.json`

Kreatix Trigger (`post.published`) > Slack: Send Message.

The message has the platform, the channel name, the link to the post (`data.post_url`) and the first 200 characters of the caption.

Set up: add the Kreatix API key, pick the Slack channel, activate the workflow. n8n must be reachable at a public https address.

## 4. Failed post email alert

File: `4-post-failed-to-email.json`

Kreatix Trigger (`post.failed`) > Send Email.

The email has the channel, the planned time, the error Kreatix recorded, the caption and the post ID.

Set up: add the Kreatix API key and SMTP credentials, set the From and To addresses, activate the workflow.

## 5. Google Sheet row to scheduled post

File: `5-google-sheet-row-to-scheduled-post.json`

Google Sheets Trigger (new row) > Kreatix: Create Post, with Dry Run off.

The sheet needs three columns:

| Column | Content |
| --- | --- |
| `caption` | The text of the post |
| `video_link` | A video already in Kreatix, or a link to your own public YouTube, TikTok, Instagram or Facebook post |
| `time` | `2026-12-05 18:00` (read in the workflow time zone) or `2026-12-05T18:00:00+03:00` |

Set up: pick the document and the sheet, pick the group to post to. Format the `time` column as plain text so Google Sheets does not rewrite it. Turn Dry Run on while you test; with it on nothing is scheduled.
