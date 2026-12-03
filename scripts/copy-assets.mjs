// Copies what tsc does not: the icons and the node codex files (*.node.json).
import { cpSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

mkdirSync(join(dist, 'icons'), { recursive: true });
cpSync(join(root, 'icons'), join(dist, 'icons'), { recursive: true });

function copyCodex(dir) {
	for (const entry of readdirSync(join(root, dir))) {
		const rel = join(dir, entry);
		if (statSync(join(root, rel)).isDirectory()) copyCodex(rel);
		else if (entry.endsWith('.node.json')) {
			mkdirSync(join(dist, dir), { recursive: true });
			cpSync(join(root, rel), join(dist, rel));
		}
	}
}
copyCodex('nodes');
