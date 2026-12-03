import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	INodePropertyOptions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

export const KREATIX_API_BASE_URL = 'https://api.kreatix.cc/api/v1';

const PLATFORM_NAMES: Record<string, string> = {
	bluesky: 'Bluesky',
	discord: 'Discord',
	facebook: 'Facebook',
	instagram: 'Instagram',
	linkedin: 'LinkedIn',
	mastodon: 'Mastodon',
	pinterest: 'Pinterest',
	telegram: 'Telegram',
	threads: 'Threads',
	tiktok: 'TikTok',
	x: 'X',
	youtube: 'YouTube',
};

export const platformName = (platform: unknown): string =>
	PLATFORM_NAMES[String(platform)] ?? String(platform ?? '');

/**
 * Kreatix answers a refused call with 4xx { error, message }. Depending on the n8n version the
 * body sits in a different place on the thrown error, so look in each of them.
 */
export function readApiError(error: unknown): { message?: string; code?: string; status?: number } {
	const e = (error ?? {}) as IDataObject;
	const response = (e.response ?? (e.cause as IDataObject | undefined)?.response ?? {}) as IDataObject;
	const context = (e.context ?? {}) as IDataObject;
	let body = response.data ?? response.body ?? context.data ?? e.error;
	if (typeof body === 'string') {
		try {
			body = JSON.parse(body);
		} catch {
			body = undefined;
		}
	}
	const data = (body && typeof body === 'object' ? body : {}) as IDataObject;
	const status = Number(e.httpCode ?? response.status ?? e.statusCode);
	return {
		message: typeof data.message === 'string' ? data.message : undefined,
		code: typeof data.error === 'string' ? data.error : undefined,
		status: Number.isFinite(status) && status > 0 ? status : undefined,
	};
}

export async function kreatixApiRequest(
	this: IExecuteFunctions | ILoadOptionsFunctions | IHookFunctions,
	method: IHttpRequestMethods,
	path: string,
	body: IDataObject = {},
	qs: IDataObject = {},
): Promise<IDataObject> {
	const options: IHttpRequestOptions = {
		method,
		url: `${KREATIX_API_BASE_URL}${path}`,
		headers: { Accept: 'application/json' },
		json: true,
	};
	if (Object.keys(qs).length) options.qs = qs;
	if (Object.keys(body).length) options.body = body;

	try {
		const response = await this.helpers.httpRequestWithAuthentication.call(this, 'kreatixApi', options);
		return (response ?? {}) as IDataObject;
	} catch (error) {
		// Show the sentence Kreatix gave ("tiktok_privacy is required ...") rather than a generic one.
		const { message, status } = readApiError(error);
		throw new NodeApiError(this.getNode(), error as JsonObject, {
			...(message ? { message } : {}),
			...(status ? { httpCode: String(status) } : {}),
		});
	}
}

export async function loadChannelOptions(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	const response = await kreatixApiRequest.call(this, 'GET', '/channels');
	const channels = (response.channels as IDataObject[] | undefined) ?? [];
	return channels.map((channel) => {
		const handle = channel.username ? ` @${String(channel.username).replace(/^@/, '')}` : '';
		const notes: string[] = [];
		if (channel.needs_reconnect) notes.push('needs reconnect');
		else if (channel.can_post === false) notes.push('cannot post');
		return {
			name: `${platformName(channel.platform)}: ${String(channel.name ?? channel.username ?? channel.id)}${handle}${notes.length ? ` (${notes.join(', ')})` : ''}`,
			value: channel.id as number,
		};
	});
}

export async function loadGroupOptions(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	const response = await kreatixApiRequest.call(this, 'GET', '/groups');
	const groups = (response.groups as IDataObject[] | undefined) ?? [];
	return groups.map((group) => {
		const count = Array.isArray(group.channels) ? group.channels.length : 0;
		return {
			name: `${String(group.name ?? group.id)} (${count} ${count === 1 ? 'channel' : 'channels'})`,
			value: group.id as number,
		};
	});
}
