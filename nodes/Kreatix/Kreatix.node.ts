import type {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { toIsoWithOffset } from './dateTime';
import { kreatixApiRequest, loadChannelOptions, loadGroupOptions } from './GenericFunctions';
import { postFields, postOperations } from './PostDescription';

function publishTime(this: IExecuteFunctions, value: unknown, field: string, itemIndex: number): string {
	try {
		return toIsoWithOffset(value, this.getTimezone());
	} catch (error) {
		throw new NodeOperationError(this.getNode(), `${field}: ${(error as Error).message}`, { itemIndex });
	}
}

function postIdOf(this: IExecuteFunctions, itemIndex: number): number {
	const raw = String(this.getNodeParameter('postId', itemIndex) ?? '').trim();
	if (!/^\d+$/.test(raw) || Number(raw) < 1) {
		throw new NodeOperationError(this.getNode(), 'Post ID must be a whole number, for example 10033.', {
			itemIndex,
		});
	}
	return Number(raw);
}

const VIDEO_FILE = /\.(mp4|mov|m4v|webm)$/i;

/**
 * Media > Upload Video: Kreatix gives an address in its storage, the file goes there straight (one
 * PUT), then Kreatix adds it to the library. The answer's media_url goes in Post > Create.
 */
async function uploadVideo(this: IExecuteFunctions, itemIndex: number): Promise<IDataObject> {
	const field = this.getNodeParameter('binaryPropertyName', itemIndex, 'data') as string;
	const binary = this.helpers.assertBinaryData(itemIndex, field);
	const extension = String(binary.fileExtension ?? '').toLowerCase();
	let filename = String(binary.fileName ?? '').trim();
	if (!VIDEO_FILE.test(filename)) filename = `${filename.replace(/\.[^.]*$/, '') || 'video'}.${VIDEO_FILE.test(`.${extension}`) ? extension : 'mp4'}`;
	if (binary.mimeType && !String(binary.mimeType).startsWith('video/')) {
		throw new NodeOperationError(this.getNode(), `"${binary.fileName ?? field}" is not a video (${binary.mimeType}). Kreatix takes .mp4, .mov, .m4v or .webm.`, {
			itemIndex,
		});
	}
	const buffer = await this.helpers.getBinaryDataBuffer(itemIndex, field);
	const presign = await kreatixApiRequest.call(this, 'POST', '/media/presign', {
		filename,
		size: buffer.length,
		...(binary.mimeType ? { content_type: binary.mimeType } : {}),
	});
	try {
		await this.helpers.httpRequest({
			method: 'PUT',
			url: String(presign.upload_url),
			headers: (presign.headers as IDataObject | undefined) ?? {},
			body: buffer,
			json: false,
		});
	} catch (error) {
		throw new NodeApiError(this.getNode(), error as JsonObject, {
			message: 'The video could not be sent to Kreatix storage. Try again; the address is good for an hour.',
		});
	}
	return await kreatixApiRequest.call(this, 'POST', '/media/confirm', {
		media_url: presign.media_url,
		key: presign.key,
		filename,
		size: buffer.length,
	});
}

function toIdList(value: unknown): number[] {
	const list = Array.isArray(value) ? value : String(value ?? '').split(',');
	return [...new Set(list.map((id) => Number(String(id).trim())).filter((id) => Number.isInteger(id) && id > 0))];
}

export class Kreatix implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Kreatix',
		name: 'kreatix',
		icon: { light: 'file:../../icons/kreatix.svg', dark: 'file:../../icons/kreatix.dark.svg' },
		group: ['output'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Schedule, list, move and cancel social media posts in Kreatix, upload videos, and read channels, groups and stats',
		defaults: { name: 'Kreatix' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'kreatixApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Channel', value: 'channel' },
					{ name: 'Group', value: 'group' },
					{ name: 'Media', value: 'media' },
					{ name: 'Post', value: 'post' },
					{ name: 'Statistic', value: 'stats' },
				],
				default: 'post',
			},

			// channel
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['channel'] } },
				options: [
					{
						name: 'Get Many',
						value: 'getAll',
						description: 'List the social media accounts connected to Kreatix',
						action: 'Get many channels',
					},
				],
				default: 'getAll',
			},
			{
				displayName: 'Platform',
				name: 'platform',
				type: 'options',
				displayOptions: { show: { resource: ['channel'], operation: ['getAll'] } },
				options: [
					{ name: 'All Platforms', value: '' },
					{ name: 'Bluesky', value: 'bluesky' },
					{ name: 'Discord', value: 'discord' },
					{ name: 'Facebook', value: 'facebook' },
					{ name: 'Instagram', value: 'instagram' },
					{ name: 'LinkedIn', value: 'linkedin' },
					{ name: 'Mastodon', value: 'mastodon' },
					{ name: 'Pinterest', value: 'pinterest' },
					{ name: 'Telegram', value: 'telegram' },
					{ name: 'Threads', value: 'threads' },
					{ name: 'TikTok', value: 'tiktok' },
					{ name: 'X', value: 'x' },
					{ name: 'YouTube', value: 'youtube' },
				],
				default: '',
				description: 'Only list channels of this platform',
			},

			// group
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['group'] } },
				options: [
					{
						name: 'Get Many',
						value: 'getAll',
						description: 'List the channel groups and the channels in each',
						action: 'Get many groups',
					},
				],
				default: 'getAll',
			},

			// media
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['media'] } },
				options: [
					{
						name: 'Upload Video',
						value: 'upload',
						description:
							'Put a video file into Kreatix (from Google Drive, Dropbox, a form) and get the media_url for Post > Create',
						action: 'Upload a video',
					},
				],
				default: 'upload',
			},
			{
				displayName: 'Input Binary Field',
				name: 'binaryPropertyName',
				type: 'string',
				required: true,
				displayOptions: { show: { resource: ['media'], operation: ['upload'] } },
				default: 'data',
				hint: 'The name of the input binary field holding the video',
				description: 'A video file up to 500 MB: .mp4, .mov, .m4v or .webm',
			},

			// post
			...postOperations,
			...postFields,

			// stats
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['stats'] } },
				options: [
					{
						name: 'Get',
						value: 'get',
						description: 'Read totals, per platform and per channel numbers, and the top posts of a period',
						action: 'Get statistics',
					},
				],
				default: 'get',
			},
			{
				displayName: 'Period',
				name: 'period',
				type: 'options',
				displayOptions: { show: { resource: ['stats'], operation: ['get'] } },
				options: [
					{ name: 'Last 30 Days', value: '30d' },
					{ name: 'Last 7 Days', value: '7d' },
					{ name: 'Last 90 Days', value: '90d' },
					{ name: 'Today', value: 'today' },
					{ name: 'Yesterday', value: 'yesterday' },
				],
				default: '7d',
				description: 'The days the numbers cover',
			},
		],
	};

	methods = {
		loadOptions: {
			async getChannels(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return await loadChannelOptions.call(this);
			},
			async getChannelsWithAll(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const channels = await loadChannelOptions.call(this);
				return [{ name: 'All Channels', value: '' }, ...channels];
			},
			async getGroups(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return await loadGroupOptions.call(this);
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				let result: IDataObject | IDataObject[];

				if (resource === 'channel' && operation === 'getAll') {
					const platform = this.getNodeParameter('platform', i, '') as string;
					const response = await kreatixApiRequest.call(this, 'GET', '/channels', {}, platform ? { platform } : {});
					result = (response.channels as IDataObject[] | undefined) ?? [];
				} else if (resource === 'group' && operation === 'getAll') {
					const response = await kreatixApiRequest.call(this, 'GET', '/groups');
					result = (response.groups as IDataObject[] | undefined) ?? [];
				} else if (resource === 'media' && operation === 'upload') {
					result = await uploadVideo.call(this, i);
				} else if (resource === 'post' && operation === 'create') {
					const body: IDataObject = {};

					const target = this.getNodeParameter('target', i) as string;
					if (target === 'group') {
						const groupId = Number(this.getNodeParameter('groupId', i));
						if (!Number.isInteger(groupId) || groupId < 1) {
							throw new NodeOperationError(this.getNode(), 'Pick a group to post to.', { itemIndex: i });
						}
						body.group_id = groupId;
					} else {
						const channelIds = toIdList(this.getNodeParameter('channelIds', i));
						if (!channelIds.length) {
							throw new NodeOperationError(this.getNode(), 'Pick at least one channel to post to.', {
								itemIndex: i,
							});
						}
						body.channel_ids = channelIds;
					}

					const caption = this.getNodeParameter('caption', i, '') as string;
					const mediaUrl = String(this.getNodeParameter('mediaUrl', i, '') ?? '').trim();
					if (caption) body.caption = caption;
					if (mediaUrl) body.media_url = mediaUrl;
					if (!mediaUrl && !caption.trim()) {
						throw new NodeOperationError(this.getNode(), 'A post needs a Media URL or a Caption.', {
							itemIndex: i,
						});
					}

					const publishMode = this.getNodeParameter('publishMode', i) as string;
					body.publish_at =
						publishMode === 'now'
							? 'now'
							: publishTime.call(this, this.getNodeParameter('publishAt', i), 'Publish At', i);

					const extra = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
					if (extra.coverUrl) body.cover_url = String(extra.coverUrl).trim();
					if (extra.tiktokPrivacy) body.tiktok_privacy = extra.tiktokPrivacy;
					if (extra.tiktokMusicConfirmed === true) body.tiktok_music_confirmed = true;
					if (extra.youtubeTitle) body.youtube_title = extra.youtubeTitle;
					if (extra.youtubePrivacy) body.youtube_privacy = extra.youtubePrivacy;
					if (extra.allowDuplicate === true) body.allow_duplicate = true;

					const firstCommentText = String(extra.firstCommentText ?? '').trim();
					if (firstCommentText) {
						const firstComment: IDataObject = { text: firstCommentText };
						if (extra.firstCommentDelay !== undefined && extra.firstCommentDelay !== '') {
							const delay = Number(extra.firstCommentDelay);
							if (!Number.isInteger(delay) || delay < 1 || delay > 120) {
								throw new NodeOperationError(
									this.getNode(),
									'First Comment Delay must be a whole number of minutes from 1 to 120.',
									{ itemIndex: i },
								);
							}
							firstComment.delay_minutes = delay;
						}
						body.first_comment = firstComment;
					} else if (extra.firstCommentDelay !== undefined) {
						throw new NodeOperationError(
							this.getNode(),
							'First Comment Delay is set but First Comment is empty. Add the comment text or remove the delay.',
							{ itemIndex: i },
						);
					}

					if (extra.repeatEvery) {
						const repeat: IDataObject = { every: extra.repeatEvery };
						if (extra.repeatUntil) {
							repeat.until = publishTime.call(this, extra.repeatUntil, 'Repeat Until', i);
						}
						body.repeat = repeat;
					} else if (extra.repeatUntil) {
						throw new NodeOperationError(
							this.getNode(),
							'Repeat Until is set but Repeat Every is not. Add Repeat Every or remove Repeat Until.',
							{ itemIndex: i },
						);
					}

					const plugComment = String(extra.plugComment ?? '').trim();
					if (plugComment) {
						const likes = extra.plugLikes === undefined || extra.plugLikes === '' ? 50 : Number(extra.plugLikes);
						if (!Number.isInteger(likes) || likes < 1) {
							throw new NodeOperationError(this.getNode(), 'Likes Comment Threshold must be a whole number of likes, 1 or more.', {
								itemIndex: i,
							});
						}
						body.plug = { likes, comment: plugComment };
					} else if (extra.plugLikes !== undefined) {
						throw new NodeOperationError(
							this.getNode(),
							'Likes Comment Threshold is set but Likes Comment is empty. Add the comment text or remove the threshold.',
							{ itemIndex: i },
						);
					}

					const dryRun = this.getNodeParameter('dryRun', i, false) as boolean;
					result = await kreatixApiRequest.call(this, 'POST', '/posts', body, dryRun ? { dry_run: 1 } : {});
				} else if (resource === 'post' && operation === 'getAll') {
					const qs: IDataObject = {
						status: this.getNodeParameter('status', i) as string,
						limit: Math.min(100, Math.max(1, Number(this.getNodeParameter('limit', i, 50)) || 50)),
					};
					const channelId = this.getNodeParameter('channelId', i, '') as string | number;
					if (channelId !== '' && channelId !== undefined && channelId !== null) qs.channel_id = channelId;
					const response = await kreatixApiRequest.call(this, 'GET', '/posts', {}, qs);
					result = (response.posts as IDataObject[] | undefined) ?? [];
				} else if (resource === 'post' && operation === 'reschedule') {
					const postId = postIdOf.call(this, i);
					const publishAt = publishTime.call(this, this.getNodeParameter('publishAt', i), 'New Publish Time', i);
					result = await kreatixApiRequest.call(this, 'PATCH', `/posts/${postId}`, { publish_at: publishAt });
				} else if (resource === 'post' && operation === 'cancel') {
					const postId = postIdOf.call(this, i);
					result = await kreatixApiRequest.call(this, 'DELETE', `/posts/${postId}`);
				} else if (resource === 'stats' && operation === 'get') {
					const period = this.getNodeParameter('period', i) as string;
					result = await kreatixApiRequest.call(this, 'GET', '/stats', {}, { period });
				} else {
					throw new NodeOperationError(
						this.getNode(),
						`The operation "${operation}" is not available for the resource "${resource}".`,
						{ itemIndex: i },
					);
				}

				returnData.push(
					...this.helpers.constructExecutionMetaData(this.helpers.returnJsonArray(result), {
						itemData: { item: i },
					}),
				);
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: (error as Error).message },
						pairedItem: { item: i },
					});
					continue;
				}
				// Errors from the API helper and from the checks above are already n8n errors and keep
				// their HTTP details; anything else is wrapped.
				const failure =
					error instanceof NodeApiError || error instanceof NodeOperationError
						? error
						: new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
				if (failure.context.itemIndex === undefined) failure.context.itemIndex = i;
				throw failure;
			}
		}

		return [returnData];
	}
}
