// Copies what the repository keeps once into the docs site before it builds, so the two never drift:
// the CHANGELOG as the Changelog page; the agent skill and the JSON schemas as files the site serves. Each schema's
// $id is its address on the site (/schema/v1/<name>.schema.json), so a tool can fetch it by its id. The site's
// llms.txt is not copied: the starlight-llms-txt plugin writes it from the pages at build.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const docs = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.resolve(docs, '..');

// A link to a file in the repository (RELEASING.md, examples/kurvball/) points at it on GitHub: the site has no copy.
// Its "Edit page" link goes to .changeset/, since a change file is how a line gets into the changelog.
const changelog = readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8')
  .replace(/^# Changelog\n+/, '')
  .replace(/\]\((?!https?:|#|\/)([^)\s]+)\)/g, '](https://github.com/kurvball/rehearse/blob/main/$1)');
writeFileSync(
  path.join(docs, 'src', 'content', 'docs', 'changelog.md'),
  `---\ntitle: Changelog\ndescription: Every change to Rehearse a user would notice, by version.\ntype: changelog\neditUrl: https://github.com/kurvball/rehearse/tree/main/.changeset\n---\n\n<!-- Copied from CHANGELOG.md by scripts/sync.mjs before each build. Edit CHANGELOG.md, not this file. -->\n\n${changelog}`,
);
mkdirSync(path.join(docs, 'public'), { recursive: true });
rmSync(path.join(docs, 'public', 'llms.txt'), { force: true });
writeFileSync(
  path.join(docs, 'public', 'SKILL.md'),
  readFileSync(path.join(root, 'skill', 'rehearse', 'SKILL.md'), 'utf8'),
);
mkdirSync(path.join(docs, 'public', 'schema'), { recursive: true });
cpSync(path.join(root, 'schema', 'v1'), path.join(docs, 'public', 'schema', 'v1'), {
  recursive: true,
  filter: (from) => !from.includes(`${path.sep}samples`),
});
