// Runs the built nodes against a stand-in for n8n and for the Kreatix API, to check the calls
// they make. Run after a build: npm run build && npm test
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { Kreatix } = require(join(root, 'dist/nodes/Kreatix/Kreatix.node.js'));
const { KreatixTrigger } = require(join(root, 'dist/nodes/KreatixTrigger/KreatixTrigger.node.js'));

const BASE = 'https://api.kreatix.cc/api/v1';
const nodeInfo = (type) => ({ id: '1', name: 'Kreatix', type, typeVersion: 1, position: [0, 0], parameters: {} });

// An error the way n8n's HTTP helper throws it for a 4xx answer.
const refusal = (status, body) =>
	Object.assign(new Error(`Request failed with status code ${status}`), { response: { status, data: body } });

function api(respond) {
	const calls = [];
	const helper = async function (credential, options) {
		calls.push({ credential, method: options.method, url: options.url, qs: options.qs, body: options.body });
		const answer = respond(options);
		if (answer instanceof Error) throw answer;
		return answer;
	};
	return { calls, helper };
}

function execute(params, respond = () => ({}), { continueOnFail = false, timeZone = 'Europe/Istanbul', binary = null, put = async () => '' } = {}) {
	const { calls, helper } = api(respond);
	const puts = [];
	const context = {
		getInputData: () => [{ json: {} }],
		getNodeParameter: (name, _index, fallback) => (name in params ? params[name] : fallback),
		getNode: () => nodeInfo('n8n-nodes-kreatix.kreatix'),
		getTimezone: () => timeZone,
		continueOnFail: () => continueOnFail,
		helpers: {
			httpRequestWithAuthentication: helper,
			httpRequest: async (options) => { puts.push(options); return await put(options); },
			assertBinaryData: (_index, field) => {
				if (!binary || field !== 'data') throw new Error(`No binary field "${field}"`);
				return binary.meta;
			},
			getBinaryDataBuffer: async () => binary.bytes,
			returnJsonArray: (data) => (Array.isArray(data) ? data : [data]).map((json) => ({ json })),
			constructExecutionMetaData: (items, { itemData }) => items.map((item) => ({ ...item, pairedItem: itemData })),
		},
	};
	return { calls, puts, run: () => new Kreatix().execute.call(context) };
}

test('Post Create sends the body the API asks for', async () => {
	const answer = { publish_at: '2026-12-05T15:00:00.000Z', scheduled: [{ channel_id: 3, platform: 'tiktok', name: 'A', post_id: 9 }], failed: [], message: 'ok' };
	const { calls, run } = execute(
		{
			resource: 'post', operation: 'create', target: 'channels', channelIds: [3, '5', 3],
			caption: 'Hello', mediaUrl: ' https://www.youtube.com/shorts/abc ', publishMode: 'schedule',
			publishAt: '2026-12-05T18:00:00', dryRun: false,
			additionalFields: {
				coverUrl: 'https://media.kreatix.cc/c.jpg', tiktokPrivacy: 'SELF_ONLY', tiktokMusicConfirmed: true,
				youtubeTitle: 'Title', youtubePrivacy: 'unlisted', allowDuplicate: true,
				firstCommentText: 'Link in bio', firstCommentDelay: 5, repeatEvery: 'week', repeatUntil: '2027-01-05 18:00',
				plugComment: 'Thanks! Guide: https://kreatix.cc', plugLikes: 40,
			},
		},
		() => answer,
	);
	const [[item]] = await run();

	assert.equal(calls.length, 1);
	assert.deepEqual(calls[0], {
		credential: 'kreatixApi', method: 'POST', url: `${BASE}/posts`, qs: undefined,
		body: {
			channel_ids: [3, 5], caption: 'Hello', media_url: 'https://www.youtube.com/shorts/abc',
			publish_at: '2026-12-05T18:00:00+03:00', cover_url: 'https://media.kreatix.cc/c.jpg',
			tiktok_privacy: 'SELF_ONLY', tiktok_music_confirmed: true, youtube_title: 'Title', youtube_privacy: 'unlisted',
			allow_duplicate: true, first_comment: { text: 'Link in bio', delay_minutes: 5 },
			repeat: { every: 'week', until: '2027-01-05T18:00:00+03:00' },
			plug: { likes: 40, comment: 'Thanks! Guide: https://kreatix.cc' },
		},
	});
	assert.deepEqual(item.json, answer);
	assert.deepEqual(item.pairedItem, { item: 0 });
});

test('Post Create to a group, now, as a dry run', async () => {
	const { calls, run } = execute({
		resource: 'post', operation: 'create', target: 'group', groupId: '12', caption: 'Text only', mediaUrl: '',
		publishMode: 'now', dryRun: true, additionalFields: {},
	});
	await run();
	assert.deepEqual(calls[0].qs, { dry_run: 1 });
	assert.deepEqual(calls[0].body, { group_id: 12, caption: 'Text only', publish_at: 'now' });
});

test('Post Create refuses bad input before it calls the API', async () => {
	const base = { resource: 'post', operation: 'create', target: 'channels', channelIds: [3], caption: 'Hi', mediaUrl: '', publishMode: 'now', dryRun: false, additionalFields: {} };
	const bad = [
		[{ channelIds: [] }, /at least one channel/],
		[{ target: 'group', groupId: '' }, /Pick a group/],
		[{ caption: '  ' }, /Media URL or a Caption/],
		[{ publishMode: 'schedule', publishAt: 'next friday' }, /Publish At: .*not a valid date/],
		[{ additionalFields: { firstCommentText: 'x', firstCommentDelay: 500 } }, /from 1 to 120/],
		[{ additionalFields: { firstCommentDelay: 5 } }, /First Comment is empty/],
		[{ additionalFields: { repeatUntil: '2027-01-01' } }, /Repeat Every is not/],
		[{ additionalFields: { plugComment: 'x', plugLikes: 0 } }, /Likes Comment Threshold must be/],
		[{ additionalFields: { plugLikes: 10 } }, /Likes Comment is empty/],
	];
	for (const [change, message] of bad) {
		const { calls, run } = execute({ ...base, ...change });
		await assert.rejects(run(), message);
		assert.equal(calls.length, 0);
	}
});

test('the other operations call the right endpoints', async () => {
	const posts = [{ id: 1 }, { id: 2 }];
	let r = execute({ resource: 'post', operation: 'getAll', status: 'failed', channelId: 7, limit: 500 }, () => ({ posts, total: 2 }));
	assert.deepEqual((await r.run())[0].map((item) => item.json), posts);
	assert.deepEqual(r.calls[0], { credential: 'kreatixApi', method: 'GET', url: `${BASE}/posts`, qs: { status: 'failed', limit: 100, channel_id: 7 }, body: undefined });

	r = execute({ resource: 'post', operation: 'getAll', status: 'upcoming', channelId: '', limit: 50 }, () => ({ posts: [] }));
	assert.deepEqual(await r.run(), [[]]);
	assert.deepEqual(r.calls[0].qs, { status: 'upcoming', limit: 50 });

	r = execute({ resource: 'post', operation: 'reschedule', postId: ' 10033 ', publishAt: '2026-12-06T09:00:00.000-05:00' });
	await r.run();
	assert.deepEqual(r.calls[0], { credential: 'kreatixApi', method: 'PATCH', url: `${BASE}/posts/10033`, qs: undefined, body: { publish_at: '2026-12-06T09:00:00.000-05:00' } });

	r = execute({ resource: 'post', operation: 'cancel', postId: '10033' }, () => ({ post_id: 10033, cancelled: true }));
	assert.deepEqual((await r.run())[0][0].json, { post_id: 10033, cancelled: true });
	assert.deepEqual([r.calls[0].method, r.calls[0].url, r.calls[0].body], ['DELETE', `${BASE}/posts/10033`, undefined]);

	r = execute({ resource: 'post', operation: 'cancel', postId: '12/../../me' });
	await assert.rejects(r.run(), /whole number/);
	assert.equal(r.calls.length, 0);

	r = execute({ resource: 'channel', operation: 'getAll', platform: 'tiktok' }, () => ({ channels: [{ id: 3 }] }));
	assert.deepEqual((await r.run())[0][0].json, { id: 3 });
	assert.deepEqual([r.calls[0].url, r.calls[0].qs], [`${BASE}/channels`, { platform: 'tiktok' }]);

	r = execute({ resource: 'channel', operation: 'getAll', platform: '' }, () => ({ channels: [] }));
	await r.run();
	assert.equal(r.calls[0].qs, undefined);

	r = execute({ resource: 'group', operation: 'getAll' }, () => ({ groups: [{ id: 1, name: 'G', channels: [] }] }));
	assert.equal((await r.run())[0].length, 1);
	assert.equal(r.calls[0].url, `${BASE}/groups`);

	r = execute({ resource: 'stats', operation: 'get', period: '30d' }, () => ({ totals: { views: 5 } }));
	assert.deepEqual((await r.run())[0][0].json, { totals: { views: 5 } });
	assert.deepEqual([r.calls[0].url, r.calls[0].qs], [`${BASE}/stats`, { period: '30d' }]);
});

test('a refusal from Kreatix surfaces with its own message', async () => {
	const params = { resource: 'post', operation: 'cancel', postId: '5' };
	const respond = () => refusal(409, { error: 'already_published', message: 'Post 5 is already published and cannot be cancelled.' });

	await assert.rejects(execute(params, respond).run(), (error) => {
		assert.equal(error.message, 'Post 5 is already published and cannot be cancelled.');
		assert.equal(error.httpCode, '409');
		return true;
	});

	const [[item]] = await execute(params, respond, { continueOnFail: true }).run();
	assert.equal(item.json.error, 'Post 5 is already published and cannot be cancelled.');
	assert.deepEqual(item.pairedItem, { item: 0 });
});

// ── trigger ─────────────────────────────────────────────────────────────────────────────────
function hooks(params, respond, { url = 'https://n8n.example.com/webhook/abc/webhook', staticData = {} } = {}) {
	const { calls, helper } = api(respond);
	const context = {
		getWorkflowStaticData: () => staticData,
		getNodeWebhookUrl: () => url,
		getNodeParameter: (name, fallback) => (name in params ? params[name] : fallback),
		getNode: () => nodeInfo('n8n-nodes-kreatix.kreatixTrigger'),
		helpers: { httpRequestWithAuthentication: helper },
		logger: { warn() {}, debug() {} },
	};
	const methods = new KreatixTrigger().webhookMethods.default;
	return { calls, staticData, url, call: (name) => methods[name].call(context) };
}

test('the trigger registers, recognises and deletes its webhook', async () => {
	const params = { events: ['post.failed'], channelIds: [7] };
	const hook = { id: 42, url: 'https://n8n.example.com/webhook/abc/webhook', events: ['post.failed'], channel_ids: [7] };

	let h = hooks(params, () => ({ webhook: hook, secret: 's'.repeat(64) }));
	assert.equal(await h.call('create'), true);
	assert.deepEqual(h.calls[0], { credential: 'kreatixApi', method: 'POST', url: `${BASE}/webhooks`, qs: undefined, body: { url: h.url, events: ['post.failed'], channel_ids: [7] } });
	assert.deepEqual(h.staticData, { webhookId: 42, webhookSecret: 's'.repeat(64) });
	const stored = h.staticData;

	// All channels: no channel_ids in the body.
	h = hooks({ events: ['post.published', 'post.failed'], channelIds: [] }, () => ({ webhook: { id: 43 }, secret: 'x' }));
	await h.call('create');
	assert.deepEqual(h.calls[0].body, { url: h.url, events: ['post.published', 'post.failed'] });

	// Kreatix only calls public https addresses: say so instead of sending a call that is refused.
	h = hooks(params, () => ({}), { url: 'http://localhost:5678/webhook/abc/webhook' });
	await assert.rejects(h.call('create'), /public https/);
	assert.equal(h.calls.length, 0);

	// Still there with the same settings.
	h = hooks(params, () => ({ webhooks: [{ id: 41, url: 'https://other.example.com/x', events: ['post.failed'], channel_ids: null }, hook] }), { staticData: { ...stored } });
	assert.equal(await h.call('checkExists'), true);
	assert.equal(h.calls.length, 1);

	// Gone on the Kreatix side.
	h = hooks(params, () => ({ webhooks: [] }), { staticData: { ...stored } });
	assert.equal(await h.call('checkExists'), false);
	assert.deepEqual(h.staticData, {});

	// Same address but other events, switched off, or a secret this workflow does not have: replaced.
	for (const [listed, data] of [
		[{ ...hook, events: ['post.published', 'post.failed'] }, { ...stored }],
		[{ ...hook, disabled: true }, { ...stored }],
		[hook, {}],
	]) {
		h = hooks(params, (options) => (options.method === 'GET' ? { webhooks: [listed] } : { deleted: true }), { staticData: data });
		assert.equal(await h.call('checkExists'), false);
		assert.deepEqual(h.calls.map((c) => `${c.method} ${c.url}`), [`GET ${BASE}/webhooks`, `DELETE ${BASE}/webhooks/42`]);
		assert.deepEqual(h.staticData, {});
	}

	h = hooks(params, () => ({ deleted: true }), { staticData: { ...stored } });
	assert.equal(await h.call('delete'), true);
	assert.deepEqual([h.calls[0].method, h.calls[0].url], ['DELETE', `${BASE}/webhooks/42`]);
	assert.deepEqual(h.staticData, {});

	// Already deleted in Kreatix: fine. Another failure: keep the ID so the next try can delete it.
	h = hooks(params, () => refusal(404, { error: 'not_found', message: 'No such webhook.' }), { staticData: { ...stored } });
	assert.equal(await h.call('delete'), true);
	assert.deepEqual(h.staticData, {});
	h = hooks(params, () => refusal(500, { error: 'server_error', message: 'Try again.' }), { staticData: { ...stored } });
	assert.equal(await h.call('delete'), false);
	assert.equal(h.staticData.webhookId, 42);
});

test('the trigger emits a signed call and refuses the rest', async () => {
	const secret = 'k'.repeat(64);
	const payload = { id: 'evt_1', event: 'post.published', created_at: '2026-12-03T10:00:05.000Z', data: { post_id: 10033, post_url: 'https://www.tiktok.com/@a/video/1', caption: 'Merhaba dünya' } };
	const raw = JSON.stringify(payload);
	const sign = (t, body = raw, key = secret) => `t=${t},v1=${createHmac('sha256', key).update(`${t}.${body}`).digest('hex')}`;
	const now = Math.floor(Date.now() / 1000);

	const receive = async ({ header, body = raw, events = ['post.published'], staticData = { webhookId: 42, webhookSecret: secret } }) => {
		const sent = {};
		const response = { status(code) { sent.status = code; return this; }, json(data) { sent.body = data; return this; } };
		const context = {
			getRequestObject: () => ({ rawBody: Buffer.from(body, 'utf8'), body: JSON.parse(body) }),
			getResponseObject: () => response,
			getWorkflowStaticData: () => staticData,
			getHeaderData: () => (header === undefined ? {} : { 'x-kreatix-signature': header, 'x-kreatix-event': JSON.parse(body).event }),
			getBodyData: () => JSON.parse(body),
			getNodeParameter: (name, fallback) => (name === 'events' ? events : fallback),
			helpers: { returnJsonArray: (data) => data.map((json) => ({ json })) },
		};
		return { result: await new KreatixTrigger().webhook.call(context), sent };
	};

	let r = await receive({ header: sign(now) });
	assert.deepEqual(r.result, { workflowData: [[{ json: payload }]] });
	assert.deepEqual(r.sent, {});

	for (const header of [undefined, 'nonsense', sign(now, raw, 'z'.repeat(64)), sign(now - 301), sign(now, raw.replace('10033', '1'))]) {
		r = await receive({ header });
		assert.deepEqual(r.result, { noWebhookResponse: true });
		assert.equal(r.sent.status, 401);
		assert.equal(r.sent.body.error, 'invalid_signature');
	}

	// No secret stored: nothing can be checked, so nothing gets through.
	r = await receive({ header: sign(now), staticData: {} });
	assert.equal(r.sent.status, 401);

	// A correctly signed event the user did not choose is acknowledged and does not start the workflow.
	r = await receive({ header: sign(now), events: ['post.failed'] });
	assert.deepEqual(r.result, { noWebhookResponse: true });
	assert.deepEqual(r.sent, { status: 200, body: { received: true, ignored: true } });
});

test('Media Upload Video: presign, one PUT of the bytes, confirm; the answer has the media_url', async () => {
	const bytes = Buffer.from('fake video bytes');
	const presign = { upload_url: 'https://acc.r2.cloudflarestorage.com/b/videos/u16/1.mp4?X-Amz-Signature=s', method: 'PUT', headers: { 'Content-Type': 'video/mp4' }, media_url: 'https://api.kreatix.cc/r2/videos/u16/1.mp4', key: 'videos/u16/1.mp4' };
	const confirmed = { media_url: presign.media_url, creative_id: 'KRX-0042', message: 'ok' };
	const { calls, puts, run } = execute(
		{ resource: 'media', operation: 'upload', binaryPropertyName: 'data' },
		(options) => (options.url.endsWith('/media/presign') ? presign : confirmed),
		{ binary: { meta: { fileName: 'Launch day.MP4', mimeType: 'video/mp4', fileExtension: 'mp4' }, bytes } },
	);
	const [[item]] = await run();
	assert.deepEqual(calls.map((c) => [c.method, c.url]), [['POST', `${BASE}/media/presign`], ['POST', `${BASE}/media/confirm`]]);
	assert.deepEqual(calls[0].body, { filename: 'Launch day.MP4', size: bytes.length, content_type: 'video/mp4' });
	assert.equal(puts.length, 1);
	assert.equal(puts[0].method, 'PUT');
	assert.equal(puts[0].url, presign.upload_url);
	assert.deepEqual(puts[0].headers, { 'Content-Type': 'video/mp4' });
	assert.equal(puts[0].body, bytes);
	assert.deepEqual(calls[1].body, { media_url: presign.media_url, key: presign.key, filename: 'Launch day.MP4', size: bytes.length });
	assert.deepEqual(item.json, confirmed);
});

test('Media Upload Video refuses a file that is not a video and names a failed PUT', async () => {
	let { calls, run } = execute(
		{ resource: 'media', operation: 'upload', binaryPropertyName: 'data' },
		() => ({}),
		{ binary: { meta: { fileName: 'notes.pdf', mimeType: 'application/pdf', fileExtension: 'pdf' }, bytes: Buffer.from('x') } },
	);
	await assert.rejects(run(), /is not a video/);
	assert.equal(calls.length, 0);
	({ calls, run } = execute(
		{ resource: 'media', operation: 'upload', binaryPropertyName: 'data' },
		() => ({ upload_url: 'https://acc.r2.cloudflarestorage.com/x', headers: {}, media_url: 'm', key: 'k' }),
		{ binary: { meta: { fileName: 'clip', mimeType: 'video/quicktime', fileExtension: 'mov' }, bytes: Buffer.from('x') }, put: async () => { throw new Error('403'); } },
	));
	await assert.rejects(run(), /could not be sent to Kreatix storage/);
	assert.equal(calls[0].body.filename, 'clip.mov');
	assert.equal(calls.length, 1, 'no confirm after a failed PUT');
});
