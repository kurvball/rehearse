// Renders a handoff package from a definition written as JSON, for a Rehearse file scenario.
//   node --conditions=development --import tsx rehearse/render-handoff.ts <definition.json> <handoff.zip>
import { readFileSync, writeFileSync } from 'node:fs';
import { renderSectionText } from '@kurvball/definition';
import type { HandoffRenderInput } from '../src/domain/rendering.js';
import { renderHandoffPackage } from '../src/infrastructure/rendering/render-handoff-package.js';

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error('Give the definition and the package to write.');
const given = JSON.parse(readFileSync(input, 'utf8')) as HandoffRenderInput;
const documents = given.documents.map((d) => ({
  ...d,
  sections: d.sections.map((s) => ({
    ...s,
    body: renderSectionText({ kind: 'blocks_v2', content: s.content }),
  })),
}));
const rendered = await renderHandoffPackage({ ...given, documents } as HandoffRenderInput);
writeFileSync(output, rendered.bytes);
process.stdout.write(
  `${rendered.fileName}: ${rendered.documentCount} documents, ${rendered.bytes.length} bytes\n`,
);
