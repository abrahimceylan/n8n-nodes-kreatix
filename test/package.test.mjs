// Run after a build: npm run build && node --test test/package.test.mjs
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const built = (rel) => join(root, 'dist', rel);

const KREATIX_TYPES = ['n8n-nodes-kreatix.kreatix', 'n8n-nodes-kreatix.kreatixTrigger'];
const KNOWN_TYPES = new Set([
	...KREATIX_TYPES,
	'n8n-nodes-base.emailSend',
	'n8n-nodes-base.filter',
	'n8n-nodes-base.googleDrive',
	'n8n-nodes-base.googleDriveTrigger',
	'n8n-nodes-base.googleSheetsTrigger',
	'n8n-nodes-base.rssFeedReadTrigger',
	'n8n-nodes-base.slack',
	'n8n-nodes-base.stickyNote',
]);

// ── package.json ────────────────────────────────────────────────────────────────────────────
test('package.json follows the community node conventions', () => {
	assert.equal(pkg.name, 'n8n-nodes-kreatix');
	assert.equal(pkg.license, 'MIT');
	assert.ok(pkg.keywords.includes('n8n-community-node-package'));
	assert.deepEqual(pkg.files, ['dist']);
	assert.equal(pkg.n8n.n8nNodesApiVersion, 1);
	assert.equal(pkg.peerDependencies['n8n-workflow'], '*');
	assert.equal(pkg.dependencies, undefined, 'a community node has no runtime dependencies');
	assert.ok(pkg.author.name && pkg.author.email);
	assert.ok(existsSync(join(root, 'LICENSE')) && existsSync(join(root, 'README.md')));
});

test('the n8n block points at files that exist after the build', () => {
	assert.ok(existsSync(join(root, 'dist')), 'dist/ is missing: run "npm run build" first');
	assert.equal(pkg.n8n.credentials.length, 1);
	assert.equal(pkg.n8n.nodes.length, 2);
	for (const rel of [...pkg.n8n.credentials, ...pkg.n8n.nodes]) {
		assert.match(rel, /^dist\//);
		assert.ok(existsSync(join(root, rel)), `${rel} does not exist`);
	}
});

test('built nodes and credentials load, and their icons and codex files are in dist', () => {
	const { Kreatix } = require(built('nodes/Kreatix/Kreatix.node.js'));
	const { KreatixTrigger } = require(built('nodes/KreatixTrigger/KreatixTrigger.node.js'));
	const { KreatixApi } = require(built('credentials/KreatixApi.credentials.js'));

	const node = new Kreatix();
	const trigger = new KreatixTrigger();
	const credential = new KreatixApi();

	assert.equal(node.description.name, 'kreatix');
	assert.equal(trigger.description.name, 'kreatixTrigger');
	assert.deepEqual(trigger.description.inputs, []);
	assert.equal(credential.name, 'kreatixApi');
	assert.equal(node.description.credentials[0].name, credential.name);
	assert.equal(trigger.description.credentials[0].name, credential.name);
	assert.equal(credential.test.request.baseURL + credential.test.request.url, 'https://api.kreatix.cc/api/v1/me');
	assert.equal(credential.authenticate.properties.headers.Authorization, '=Bearer {{$credentials.apiKey}}');
	for (const method of ['checkExists', 'create', 'delete']) {
		assert.equal(typeof trigger.webhookMethods.default[method], 'function');
	}

	const iconsOf = (icon, from) => Object.values(icon).map((ref) => join(dirname(from), String(ref).replace(/^file:/, '')));
	const icons = [
		...iconsOf(node.description.icon, built('nodes/Kreatix/Kreatix.node.js')),
		...iconsOf(trigger.description.icon, built('nodes/KreatixTrigger/KreatixTrigger.node.js')),
		...iconsOf(credential.icon, built('credentials/KreatixApi.credentials.js')),
	];
	assert.equal(icons.length, 6);
	for (const icon of icons) {
		assert.ok(existsSync(icon), `${icon} does not exist`);
		const svg = readFileSync(icon, 'utf8');
		assert.ok(!/gradient/i.test(svg), 'the icon has no gradients');
	}

	for (const [rel, name] of [
		['nodes/Kreatix/Kreatix.node.json', KREATIX_TYPES[0]],
		['nodes/KreatixTrigger/KreatixTrigger.node.json', KREATIX_TYPES[1]],
	]) {
		assert.equal(JSON.parse(readFileSync(built(rel), 'utf8')).node, name);
	}

	// Every operation of the contract is there.
	const operations = {};
	for (const property of node.description.properties) {
		if (property.name !== 'operation') continue;
		operations[property.displayOptions.show.resource[0]] = property.options.map((o) => o.value).sort();
	}
	assert.deepEqual(operations, {
		channel: ['getAll'],
		group: ['getAll'],
		media: ['upload'],
		post: ['cancel', 'create', 'getAll', 'reschedule'],
		stats: ['get'],
	});
});

// ── webhook signature ───────────────────────────────────────────────────────────────────────
test('the signature check accepts a correct HMAC and rejects a wrong one and an old timestamp', () => {
	const { verifyKreatixSignature, signKreatixPayload } = require(built('nodes/KreatixTrigger/signature.js'));
	const secret = 'a'.repeat(64);
	const now = 1_796_256_000;
	const body = JSON.stringify({
		id: 'evt_0123456789abcdef01234567',
		event: 'post.published',
		created_at: '2026-12-03T10:00:00.000Z',
		data: { post_id: 10033, channel_id: 7, platform: 'tiktok', caption: 'Günaydın ☀', post_url: 'https://www.tiktok.com/@a/video/1' },
	});
	// Built here the way the Kreatix server builds it, not with the helper under test.
	const header = (t, raw = body, key = secret) =>
		`t=${t},v1=${createHmac('sha256', key).update(`${t}.${raw}`).digest('hex')}`;
	const check = (h, raw = body, key = secret, nowSeconds = now) => verifyKreatixSignature(key, raw, h, { nowSeconds });

	assert.deepEqual(check(header(now)), { valid: true });
	assert.deepEqual(check(header(now), Buffer.from(body, 'utf8')), { valid: true }, 'a Buffer body works too');
	assert.deepEqual(check([header(now)]), { valid: true }, 'a header given as a list works too');
	assert.equal(signKreatixPayload(secret, body, now), header(now));

	// Wrong HMAC: another secret, a changed body, a changed digest, a changed timestamp.
	assert.deepEqual(check(header(now, body, 'b'.repeat(64))), { valid: false, reason: 'mismatch' });
	assert.deepEqual(check(header(now), body.replace('10033', '10034')), { valid: false, reason: 'mismatch' });
	const flipped = header(now).replace(/.$/, (c) => (c === '0' ? '1' : '0'));
	assert.deepEqual(check(flipped), { valid: false, reason: 'mismatch' });
	assert.deepEqual(check(header(now).replace(`t=${now}`, `t=${now - 1}`)), { valid: false, reason: 'mismatch' });

	// Old timestamp: five minutes is the limit, also when the HMAC itself is right.
	assert.deepEqual(check(header(now - 300)), { valid: true });
	assert.deepEqual(check(header(now - 301)), { valid: false, reason: 'expired' });
	assert.deepEqual(check(header(now - 3600)), { valid: false, reason: 'expired' });
	assert.deepEqual(check(header(now + 301)), { valid: false, reason: 'expired' });

	// Missing or malformed.
	assert.deepEqual(check(undefined), { valid: false, reason: 'missing' });
	assert.deepEqual(check(''), { valid: false, reason: 'missing' });
	assert.deepEqual(check(header(now), body, ''), { valid: false, reason: 'missing' });
	assert.deepEqual(check('v1=abc'), { valid: false, reason: 'malformed' });
	assert.deepEqual(check(`t=${now},v1=zz`), { valid: false, reason: 'malformed' });
	assert.deepEqual(check(`t=${now},v1=${'A'.repeat(64)}`), { valid: false, reason: 'malformed' });
});

// ── publish times ───────────────────────────────────────────────────────────────────────────
test('times get the UTC offset the Kreatix API asks for', () => {
	const { toIsoWithOffset } = require(built('nodes/Kreatix/dateTime.js'));
	// The check the API runs on publish_at.
	const API = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:?\d{2})$/;

	const cases = [
		['2026-12-05T18:00:00', 'Europe/Istanbul', '2026-12-05T18:00:00+03:00'],
		['2026-12-05 18:00', 'Europe/Istanbul', '2026-12-05T18:00:00+03:00'],
		['2026-12-05', 'Europe/Istanbul', '2026-12-05T00:00:00+03:00'],
		['2026-12-05T18:00:00', 'America/New_York', '2026-12-05T18:00:00-05:00'],
		['2026-07-05T18:00:00', 'America/New_York', '2026-07-05T18:00:00-04:00'],
		['2026-07-05T09:30:00', 'Asia/Kolkata', '2026-07-05T09:30:00+05:30'],
		['2026-12-05T18:00:00', 'UTC', '2026-12-05T18:00:00+00:00'],
		['2026-12-05T18:00:00.000+03:00', 'America/New_York', '2026-12-05T18:00:00.000+03:00'],
		['2026-12-05T15:00:00Z', 'Europe/Istanbul', '2026-12-05T15:00:00Z'],
		['2026-12-05 18:00:00 +0300', 'UTC', '2026-12-05T18:00:00+0300'],
	];
	for (const [input, zone, expected] of cases) {
		const got = toIsoWithOffset(input, zone);
		assert.equal(got, expected, `${input} in ${zone}`);
		assert.match(got, API);
	}

	// The instant is the wall clock time in the zone.
	assert.equal(new Date(toIsoWithOffset('2026-12-05T18:00:00', 'Europe/Istanbul')).toISOString(), '2026-12-05T15:00:00.000Z');
	// The hour after the clocks go back in New York (01.11.2026 02:00 -> 01:00) is standard time again.
	assert.equal(toIsoWithOffset('2026-11-01T03:00:00', 'America/New_York'), '2026-11-01T03:00:00-05:00');
	assert.equal(toIsoWithOffset('2026-10-31T23:00:00', 'America/New_York'), '2026-10-31T23:00:00-04:00');

	assert.equal(toIsoWithOffset(new Date('2026-12-05T15:00:00Z'), 'Europe/Istanbul'), '2026-12-05T15:00:00.000Z');
	assert.equal(toIsoWithOffset({ toISO: () => '2026-12-05T18:00:00.000+03:00' }, 'UTC'), '2026-12-05T18:00:00.000+03:00');

	for (const bad of ['', '   ', 'tomorrow at six', '2026-13-40T10:00:00', '2026-02-30 10:00', '2026-12-05T25:00:00']) {
		assert.throws(() => toIsoWithOffset(bad, 'Europe/Istanbul'), Error, `"${bad}" is refused`);
	}
});

// ── templates ───────────────────────────────────────────────────────────────────────────────
test('every template parses, is wired up and only uses known node types', () => {
	const { Kreatix } = require(built('nodes/Kreatix/Kreatix.node.js'));
	const { KreatixTrigger } = require(built('nodes/KreatixTrigger/KreatixTrigger.node.js'));
	const properties = {
		[KREATIX_TYPES[0]]: new Kreatix().description.properties,
		[KREATIX_TYPES[1]]: new KreatixTrigger().description.properties,
	};
	const additional = new Set(
		properties[KREATIX_TYPES[0]].find((p) => p.name === 'additionalFields').options.map((o) => o.name),
	);

	const dir = join(root, 'templates');
	const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
	assert.equal(files.length, 5);
	const readme = readFileSync(join(dir, 'README.md'), 'utf8');

	for (const file of files) {
		const workflow = JSON.parse(readFileSync(join(dir, file), 'utf8'));
		assert.ok(typeof workflow.name === 'string' && workflow.name, `${file}: name`);
		assert.ok(Array.isArray(workflow.nodes) && workflow.nodes.length >= 2, `${file}: nodes`);
		assert.ok(readme.includes(file), `${file} has a section in templates/README.md`);

		const names = new Set();
		let kreatixNodes = 0;
		for (const node of workflow.nodes) {
			assert.ok(KNOWN_TYPES.has(node.type), `${file}: unknown node type ${node.type}`);
			assert.ok(node.id && node.name && node.typeVersion && Array.isArray(node.position), `${file}: ${node.name} is complete`);
			assert.ok(!names.has(node.name), `${file}: node name ${node.name} is used twice`);
			names.add(node.name);

			if (!KREATIX_TYPES.includes(node.type)) continue;
			kreatixNodes++;
			const known = properties[node.type];
			for (const [key, value] of Object.entries(node.parameters)) {
				const property = known.find((p) => p.name === key);
				assert.ok(property, `${file}: ${node.name} sets "${key}", which the node does not have`);
				if (property.type === 'options' && typeof value === 'string' && !value.startsWith('=') && !property.typeOptions) {
					const allowed = known.filter((p) => p.name === key).flatMap((p) => p.options.map((o) => o.value));
					assert.ok(allowed.includes(value), `${file}: ${node.name} "${key}" = "${value}"`);
				}
			}
			for (const key of Object.keys(node.parameters.additionalFields ?? {})) {
				assert.ok(additional.has(key), `${file}: ${node.name} sets the additional field "${key}", which the node does not have`);
			}
			if (node.type === KREATIX_TYPES[1]) {
				for (const event of node.parameters.events) assert.match(event, /^post\.(published|failed)$/);
			}
		}
		assert.ok(kreatixNodes >= 1, `${file}: uses a Kreatix node`);

		for (const [from, outputs] of Object.entries(workflow.connections)) {
			assert.ok(names.has(from), `${file}: connection from unknown node ${from}`);
			for (const link of outputs.main.flat()) assert.ok(names.has(link.node), `${file}: connection to unknown node ${link.node}`);
		}
	}

	const one = (n) => JSON.parse(readFileSync(join(dir, files[n - 1]), 'utf8')).nodes.find((node) => KREATIX_TYPES.includes(node.type));
	assert.equal(one(3).parameters.events.join(), 'post.published');
	assert.equal(one(4).parameters.events.join(), 'post.failed');
	assert.equal(one(5).parameters.dryRun, false);
	// Template 1 copies the Drive file into Kreatix first: Download > Upload Video > Create Post on its media_url.
	const first = JSON.parse(readFileSync(join(dir, files[0]), 'utf8'));
	const kreatixOps = first.nodes.filter((node) => KREATIX_TYPES.includes(node.type)).map((node) => `${node.parameters.resource}.${node.parameters.operation}`);
	assert.deepEqual(kreatixOps, ['media.upload', 'post.create']);
	const create = first.nodes.find((node) => node.parameters.operation === 'create');
	assert.equal(create.parameters.target, 'group');
	assert.equal(create.parameters.mediaUrl, '={{ $json.media_url }}');
	assert.ok(!JSON.stringify(first).includes('webContentLink'), 'no public Drive link');
	assert.equal(first.connections['Download the Video'].main[0][0].node, 'Upload to Kreatix');
});

// ── wording ─────────────────────────────────────────────────────────────────────────────────
test('no em dashes anywhere in the package', () => {
	const skip = new Set(['node_modules', 'dist', '.git']);
	const dashes = new RegExp(`[${String.fromCharCode(0x2014, 0x2013)}]`);
	const walk = (dir) =>
		readdirSync(dir).flatMap((entry) => {
			if (skip.has(entry)) return [];
			const path = join(dir, entry);
			return statSync(path).isDirectory() ? walk(path) : [path];
		});
	for (const file of walk(root)) {
		if (!/\.(ts|mjs|js|json|md|svg)$/.test(file) && !/LICENSE$/.test(file)) continue;
		if (/package-lock\.json$/.test(file)) continue;
		assert.ok(!dashes.test(readFileSync(file, "utf8")), `${file} has an em or en dash`);
	}
});
