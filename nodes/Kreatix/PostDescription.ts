import type { INodeProperties } from 'n8n-workflow';

export const postOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['post'] } },
		options: [
			{
				name: 'Cancel',
				value: 'cancel',
				description: 'Cancel a scheduled post before it goes out',
				action: 'Cancel a post',
			},
			{
				name: 'Create',
				value: 'create',
				description: 'Publish a post now or schedule it for later, on one or more channels',
				action: 'Create a post',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'List upcoming, recent, published or failed posts',
				action: 'Get many posts',
			},
			{
				name: 'Reschedule',
				value: 'reschedule',
				description: 'Move a scheduled post to another time',
				action: 'Reschedule a post',
			},
		],
		default: 'create',
	},
];

export const postFields: INodeProperties[] = [
	// ----------------------------------------
	//             post: create
	// ----------------------------------------
	{
		displayName: 'Post To',
		name: 'target',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['post'], operation: ['create'] } },
		options: [
			{
				name: 'Channels',
				value: 'channels',
				description: 'Pick one or more connected channels',
			},
			{
				name: 'Group',
				value: 'group',
				description: 'Post to every channel in a Kreatix group',
			},
		],
		default: 'channels',
	},
	{
		displayName: 'Channel Names or IDs',
		name: 'channelIds',
		type: 'multiOptions',
		typeOptions: { loadOptionsMethod: 'getChannels' },
		required: true,
		displayOptions: { show: { resource: ['post'], operation: ['create'], target: ['channels'] } },
		default: [],
		description:
			'The channels to post to. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	},
	{
		displayName: 'Group Name or ID',
		name: 'groupId',
		type: 'options',
		typeOptions: { loadOptionsMethod: 'getGroups' },
		required: true,
		displayOptions: { show: { resource: ['post'], operation: ['create'], target: ['group'] } },
		default: '',
		description:
			'The group whose channels get the post. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	},
	{
		displayName: 'Caption',
		name: 'caption',
		type: 'string',
		typeOptions: { rows: 4 },
		displayOptions: { show: { resource: ['post'], operation: ['create'] } },
		default: '',
		description: 'The text of the post. Needed when there is no video.',
	},
	{
		displayName: 'Media URL',
		name: 'mediaUrl',
		type: 'string',
		displayOptions: { show: { resource: ['post'], operation: ['create'] } },
		default: '',
		placeholder: 'https://www.youtube.com/shorts/...',
		description:
			'A video in Kreatix: the media_url from Media > Upload Video or of a post from Get Many. Or a link to your own public YouTube, TikTok, Instagram or Facebook post, which Kreatix imports. Leave empty for a text post; only Facebook, LinkedIn and X take text on its own.',
	},
	{
		displayName: 'When to Publish',
		name: 'publishMode',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['post'], operation: ['create'] } },
		options: [
			{
				name: 'At a Set Time',
				value: 'schedule',
				description: 'Schedule the post for a date and time',
			},
			{
				name: 'Now',
				value: 'now',
				description: 'Publish as soon as Kreatix accepts the post',
			},
		],
		default: 'schedule',
	},
	{
		displayName: 'Publish At',
		name: 'publishAt',
		type: 'dateTime',
		required: true,
		displayOptions: { show: { resource: ['post'], operation: ['create'], publishMode: ['schedule'] } },
		default: '',
		description:
			'When the post goes out. A value without a UTC offset is read in the time zone of the workflow.',
	},
	{
		displayName: 'Dry Run',
		name: 'dryRun',
		type: 'boolean',
		displayOptions: { show: { resource: ['post'], operation: ['create'] } },
		default: false,
		description:
			'Whether to only check the post. Kreatix runs every check and answers what it would schedule, but writes nothing.',
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		displayOptions: { show: { resource: ['post'], operation: ['create'] } },
		default: {},
		options: [
			{
				displayName: 'Allow Duplicate',
				name: 'allowDuplicate',
				type: 'boolean',
				default: false,
				description:
					'Whether to post even when the same video already went to the same channel. Kreatix refuses such a post otherwise.',
			},
			{
				displayName: 'Cover URL',
				name: 'coverUrl',
				type: 'string',
				default: '',
				description:
					'A cover picture stored in Kreatix, for example the thumbnail_url of a post from Get Many',
			},
			{
				displayName: 'First Comment',
				name: 'firstCommentText',
				type: 'string',
				typeOptions: { rows: 2 },
				default: '',
				description: 'A comment Kreatix adds under the post after it is published',
			},
			{
				displayName: 'First Comment Delay (Minutes)',
				name: 'firstCommentDelay',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 120, numberPrecision: 0 },
				default: 1,
				description:
					'How many minutes after publishing the first comment is added, from 1 to 120. Needs First Comment.',
			},
			{
				displayName: 'Likes Comment',
				name: 'plugComment',
				type: 'string',
				typeOptions: { rows: 2 },
				default: '',
				description:
					'A comment Kreatix adds under the post once it has the likes in Likes Comment Threshold: a reply on X and Bluesky, a comment on YouTube. Checked every 6 hours for 3 days.',
			},
			{
				displayName: 'Likes Comment Threshold',
				name: 'plugLikes',
				type: 'number',
				typeOptions: { minValue: 1, numberPrecision: 0 },
				default: 50,
				description: 'How many likes the post needs before Likes Comment is added. Needs Likes Comment.',
			},
			{
				displayName: 'Repeat Every',
				name: 'repeatEvery',
				type: 'options',
				options: [
					{ name: 'Day', value: 'day' },
					{ name: 'Week', value: 'week' },
					{ name: '2 Weeks', value: '2weeks' },
					{ name: 'Month', value: 'month' },
				],
				default: 'week',
				description: 'Post the same thing again at this interval. Not available for X channels.',
			},
			{
				displayName: 'Repeat Until',
				name: 'repeatUntil',
				type: 'dateTime',
				default: '',
				description:
					'When the repeating stops. Needs Repeat Every. Without it the post repeats until you cancel it.',
			},
			{
				displayName: 'TikTok Music Confirmed',
				name: 'tiktokMusicConfirmed',
				type: 'boolean',
				default: true,
				description:
					"Whether you confirm the video follows TikTok's Music Usage Confirmation. TikTok requires this, so turn it on when a TikTok channel is targeted.",
			},
			{
				displayName: 'TikTok Privacy',
				name: 'tiktokPrivacy',
				type: 'options',
				options: [
					{ name: 'Everyone', value: 'PUBLIC_TO_EVERYONE' },
					{ name: 'Followers', value: 'FOLLOWER_OF_CREATOR' },
					{ name: 'Friends (Mutual Followers)', value: 'MUTUAL_FOLLOW_FRIENDS' },
					{ name: 'Only Me', value: 'SELF_ONLY' },
				],
				default: 'PUBLIC_TO_EVERYONE',
				description: 'Who can see the video on TikTok. Required when a TikTok channel is targeted.',
			},
			{
				displayName: 'YouTube Privacy',
				name: 'youtubePrivacy',
				type: 'options',
				options: [
					{ name: 'Private', value: 'private' },
					{ name: 'Public', value: 'public' },
					{ name: 'Unlisted', value: 'unlisted' },
				],
				default: 'public',
				description: 'Who can see the video on YouTube',
			},
			{
				displayName: 'YouTube Title',
				name: 'youtubeTitle',
				type: 'string',
				default: '',
				description: 'The title of the video on YouTube',
			},
		],
	},

	// ----------------------------------------
	//             post: getAll
	// ----------------------------------------
	{
		displayName: 'Status',
		name: 'status',
		type: 'options',
		displayOptions: { show: { resource: ['post'], operation: ['getAll'] } },
		options: [
			{ name: 'Failed', value: 'failed', description: 'Posts that could not be published' },
			{ name: 'Published', value: 'published', description: 'Posts that went out' },
			{ name: 'Recent', value: 'recent', description: 'The latest posts, published or failed' },
			{ name: 'Upcoming', value: 'upcoming', description: 'Scheduled posts that have not gone out yet' },
		],
		default: 'upcoming',
		description: 'Which posts to list',
	},
	{
		displayName: 'Channel Name or ID',
		name: 'channelId',
		type: 'options',
		typeOptions: { loadOptionsMethod: 'getChannelsWithAll' },
		displayOptions: { show: { resource: ['post'], operation: ['getAll'] } },
		default: '',
		description:
			'Only list posts of this channel. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1, maxValue: 100 },
		displayOptions: { show: { resource: ['post'], operation: ['getAll'] } },
		default: 50,
		description: 'Max number of results to return',
	},

	// ----------------------------------------
	//        post: reschedule + cancel
	// ----------------------------------------
	{
		displayName: 'Post ID',
		name: 'postId',
		type: 'string',
		required: true,
		displayOptions: { show: { resource: ['post'], operation: ['reschedule', 'cancel'] } },
		default: '',
		description: 'The ID of the scheduled post, as shown by Get Many or returned by Create',
	},
	{
		displayName: 'New Publish Time',
		name: 'publishAt',
		type: 'dateTime',
		required: true,
		displayOptions: { show: { resource: ['post'], operation: ['reschedule'] } },
		default: '',
		description:
			'The new time for the post. A value without a UTC offset is read in the time zone of the workflow.',
	},
];
