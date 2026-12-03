import type {
	IDataObject,
	IHookFunctions,
	ILoadOptionsFunctions,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { kreatixApiRequest, loadChannelOptions, readApiError } from '../Kreatix/GenericFunctions';
import { SIGNATURE_HEADER, verifyKreatixSignature } from './signature';

const EVENTS = ['post.published', 'post.failed'];

const REFUSALS: Record<string, string> = {
	missing: 'The X-Kreatix-Signature header is missing.',
	malformed: 'The X-Kreatix-Signature header is not in the form t=<seconds>,v1=<hex>.',
	expired: 'The signature timestamp is more than five minutes away from now.',
	mismatch: 'The signature does not match the body.',
};

function chosenEvents(this: IHookFunctions | IWebhookFunctions): string[] {
	const chosen = (this.getNodeParameter('events', []) as string[]).filter((event) => EVENTS.includes(event));
	return chosen.length ? chosen : [...EVENTS];
}

function chosenChannelIds(this: IHookFunctions): number[] {
	const value = this.getNodeParameter('channelIds', []) as unknown;
	const list = Array.isArray(value) ? value : String(value ?? '').split(',');
	return [...new Set(list.map((id) => Number(String(id).trim())).filter((id) => Number.isInteger(id) && id > 0))];
}

const sameSet = (a: unknown[], b: unknown[]): boolean =>
	a.length === b.length && [...a].map(String).sort().join(',') === [...b].map(String).sort().join(',');

export class KreatixTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Kreatix Trigger',
		name: 'kreatixTrigger',
		icon: { light: 'file:../../icons/kreatix.svg', dark: 'file:../../icons/kreatix.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["events"].join(", ")}}',
		description: 'Starts the workflow when a Kreatix post is published or fails',
		defaults: { name: 'Kreatix Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'kreatixApi', required: true }],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'webhook',
			},
		],
		properties: [
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				options: [
					{
						name: 'Post Failed',
						value: 'post.failed',
						description: 'A post could not be published. The payload carries the error.',
					},
					{
						name: 'Post Published',
						value: 'post.published',
						description: 'A post went out. The payload carries the link to the post.',
					},
				],
				default: ['post.published', 'post.failed'],
				description: 'The events that start the workflow',
			},
			{
				displayName: 'Channel Names or IDs',
				name: 'channelIds',
				type: 'multiOptions',
				typeOptions: { loadOptionsMethod: 'getChannels' },
				default: [],
				description:
					'Only start the workflow for posts of these channels. Leave empty for all channels. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
		],
	};

	methods = {
		loadOptions: {
			async getChannels(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return await loadChannelOptions.call(this);
			},
		},
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const staticData = this.getWorkflowStaticData('node');
				const webhookUrl = this.getNodeWebhookUrl('default');
				const events = chosenEvents.call(this);
				const channelIds = chosenChannelIds.call(this);

				const response = await kreatixApiRequest.call(this, 'GET', '/webhooks');
				const webhooks = (response.webhooks as IDataObject[] | undefined) ?? [];

				let found = false;
				for (const webhook of webhooks) {
					if (webhook.url !== webhookUrl) continue;
					const usable =
						staticData.webhookSecret !== undefined &&
						String(webhook.id) === String(staticData.webhookId) &&
						webhook.disabled !== true &&
						sameSet((webhook.events as string[] | undefined) ?? EVENTS, events) &&
						sameSet((webhook.channel_ids as number[] | null | undefined) ?? [], channelIds);
					if (usable) {
						found = true;
						continue;
					}
					// A webhook for this address whose secret is not known here, that Kreatix switched off,
					// or that has other settings: remove it so create() makes a fresh one.
					await kreatixApiRequest.call(this, 'DELETE', `/webhooks/${encodeURIComponent(String(webhook.id))}`);
				}

				if (!found) {
					delete staticData.webhookId;
					delete staticData.webhookSecret;
				}
				return found;
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const webhookUrl = this.getNodeWebhookUrl('default');
				if (!webhookUrl) {
					throw new NodeOperationError(this.getNode(), 'n8n did not give this node a webhook address.');
				}
				if (!/^https:\/\//i.test(webhookUrl)) {
					throw new NodeOperationError(
						this.getNode(),
						'Kreatix only sends webhooks to public https addresses.',
						{
							description: `This n8n instance gives the address ${webhookUrl}. Set WEBHOOK_URL to the public https address of your n8n, or use a tunnel while testing.`,
						},
					);
				}

				const body: IDataObject = { url: webhookUrl, events: chosenEvents.call(this) };
				const channelIds = chosenChannelIds.call(this);
				if (channelIds.length) body.channel_ids = channelIds;

				const response = await kreatixApiRequest.call(this, 'POST', '/webhooks', body);
				const webhook = (response.webhook ?? {}) as IDataObject;
				if (webhook.id === undefined || typeof response.secret !== 'string' || !response.secret) {
					throw new NodeOperationError(
						this.getNode(),
						'Kreatix made the webhook but did not return its ID and secret, so calls could not be checked.',
					);
				}

				const staticData = this.getWorkflowStaticData('node');
				staticData.webhookId = webhook.id as number;
				staticData.webhookSecret = response.secret;
				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const staticData = this.getWorkflowStaticData('node');
				if (staticData.webhookId !== undefined) {
					try {
						await kreatixApiRequest.call(
							this,
							'DELETE',
							`/webhooks/${encodeURIComponent(String(staticData.webhookId))}`,
						);
					} catch (error) {
						// Already gone on the Kreatix side is fine; anything else is reported to n8n.
						const status = readApiError(error).status ?? Number((error as { httpCode?: string }).httpCode);
						if (status !== 404) {
							this.logger.warn(`Kreatix Trigger: could not delete webhook ${String(staticData.webhookId)}: ${(error as Error).message}`);
							return false;
						}
						this.logger.debug(`Kreatix Trigger: webhook ${String(staticData.webhookId)} was already deleted.`);
					}
					delete staticData.webhookId;
					delete staticData.webhookSecret;
				}
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const request = this.getRequestObject() as unknown as { rawBody?: Buffer | string; body?: unknown };
		const response = this.getResponseObject();
		const staticData = this.getWorkflowStaticData('node');
		const secret = typeof staticData.webhookSecret === 'string' ? staticData.webhookSecret : '';

		// The signature covers the bytes Kreatix sent, so use the raw body. n8n keeps it for JSON calls.
		const rawBody = request.rawBody ?? JSON.stringify(request.body ?? {});
		const check = verifyKreatixSignature(secret, rawBody, this.getHeaderData()[SIGNATURE_HEADER]);
		if (!check.valid) {
			response.status(401).json({
				error: 'invalid_signature',
				message: secret
					? REFUSALS[check.reason ?? 'mismatch']
					: 'This workflow has no webhook secret stored. Deactivate and activate it again.',
			});
			return { noWebhookResponse: true };
		}

		const body = this.getBodyData();
		// Anything other than the chosen events (a ping, a new event type) is acknowledged and dropped.
		if (!chosenEvents.call(this).includes(String(body.event))) {
			response.status(200).json({ received: true, ignored: true });
			return { noWebhookResponse: true };
		}

		return { workflowData: [this.helpers.returnJsonArray([body])] };
	}
}
