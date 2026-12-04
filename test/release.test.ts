import { describe, expect, it } from 'vitest';
import { changelogSection, tidyChangelog } from '../scripts/changelog.ts';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { distTagOf, recordRelease } from '../scripts/release.ts';

const KEPT = [
  '# Changelog',
  '',
  'Every change a user would notice is written down here, newest first.',
  '',
  '## [1.0.1] - 2026-12-03',
  '',
  '### Fixed',
  '',
  '- The drive starts first.',
  '',
  '## [1.0.0] - 2026-12-03',
  '',
  '- The first release.',
  '',
].join('\n');

const versioned = KEPT.replace(
  '# Changelog\n',
  '# Changelog\n\n## 1.1.0\n\n### Minor Changes\n\n- abc1234: A new command.\n\n### Patch Changes\n\n- def5678: A fix.\n',
);

describe('the changelog after changeset version', () => {
  it('moves the new version below the introduction, dated, and leaves the history alone', () => {
    const tidied = tidyChangelog(versioned, '2026-12-04');
    expect(tidied.moved).toEqual(['1.1.0']);
    expect(tidied.text).toBe(
      [
        '# Changelog',
        '',
        'Every change a user would notice is written down here, newest first.',
        '',
        '## 1.1.0',
        '',
        '_Released 2026-12-04._',
        '',
        '### Minor Changes',
        '',
        '- A new command.',
        '',
        '### Patch Changes',
        '',
        '- A fix.',
        '',
        '## [1.0.1] - 2026-12-03',
        '',
        '### Fixed',
        '',
        '- The drive starts first.',
        '',
        '## [1.0.0] - 2026-12-03',
        '',
        '- The first release.',
        '',
      ].join('\n'),
    );
  });

  it('keeps every paragraph of a changeset in its entry', () => {
    const long = KEPT.replace(
      '# Changelog\n',
      '# Changelog\n\n## 1.0.2\n\n### Patch Changes\n\n- abc1234: A fix.\n\n  Its second paragraph, indented.\n',
    );
    const tidied = tidyChangelog(long, '2026-12-04').text;
    expect(changelogSection(tidied, '1.0.2')).toBe(
      '### Patch Changes\n\n- A fix.\n\n  Its second paragraph, indented.',
    );
    expect(tidied.indexOf('Every change a user')).toBeLessThan(tidied.indexOf('## 1.0.2'));
  });

  it('dates a version once, however often it runs', () => {
    const once = tidyChangelog(versioned, '2026-12-04').text;
    expect(tidyChangelog(once, '2026-12-05').text).toBe(once);
  });

  it('dates the next release too, which Changesets writes just above the last', () => {
    const first = tidyChangelog(versioned, '2026-12-04').text;
    const next = first.replace(
      '## 1.1.0\n',
      '## 1.1.1\n\n### Patch Changes\n\n- 9abcdef: Another fix.\n\n## 1.1.0\n',
    );
    const tidied = tidyChangelog(next, '2026-12-05');
    expect(tidied.moved).toEqual(['1.1.1']);
    expect(tidied.text).toContain('## 1.1.1\n\n_Released 2026-12-05._\n\n### Patch Changes');
    expect(tidied.text).toContain('## 1.1.0\n\n_Released 2026-12-04._');
    const order = ['Every change a user', '## 1.1.1', '## 1.1.0', '## [1.0.1]'].map((mark) =>
      tidied.text.indexOf(mark),
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('changes nothing when no version came in', () => {
    expect(tidyChangelog(KEPT, '2026-12-04')).toEqual({ text: KEPT, moved: [] });
  });

  it('gives a version its section, as the release notes', () => {
    const tidied = tidyChangelog(versioned, '2026-12-04').text;
    expect(changelogSection(tidied, '1.1.0')).toBe(
      '### Minor Changes\n\n- A new command.\n\n### Patch Changes\n\n- A fix.',
    );
    expect(changelogSection(tidied, '1.0.0')).toBe('- The first release.');
    expect(changelogSection(tidied, '0.9.0')).toBeNull();
  });
});

describe('the changelog Rehearse keeps', () => {
  it('reads each entry as its changeset says, without the commit before it or lines of spaces', () => {
    const text = KEPT.replace(
      '# Changelog\n',
      '# Changelog\n\n## 1.0.2\n\n### Patch Changes\n\n- abc1234: A fix.\n  \n  Its second paragraph.\n',
    );
    const tidied = tidyChangelog(text, '2026-12-04').text;
    expect(changelogSection(tidied, '1.0.2')).toBe(
      '### Patch Changes\n\n- A fix.\n\n  Its second paragraph.',
    );
    expect(tidied).toContain('- The drive starts first.');
  });
});

describe('a changeset that announces', () => {
  it('leaves its announce block out of the changelog and the release notes: the block is for tools', () => {
    const text = KEPT.replace(
      '# Changelog\n',
      [
        '# Changelog',
        '',
        '## 1.3.0',
        '',
        '### Minor Changes',
        '',
        '- abc1234: Prices are sent with two decimals.',
        '  ',
        '  ```announce',
        '  rehearse: api/items.hurl#The owner sees every item',
        '  cast: pricing-assistant',
        '  ```',
        '- def5678: A new command.',
        '',
        '  Its second paragraph.',
        '  ',
        '  ```announce',
        '  rehearse: report/*.rehearse.yaml',
        '  ```',
        '  ',
        '  Its third paragraph.',
        '',
      ].join('\n'),
    );
    const tidied = tidyChangelog(text, '2026-12-04').text;
    expect(changelogSection(tidied, '1.3.0')).toBe(
      [
        '### Minor Changes',
        '',
        '- Prices are sent with two decimals.',
        '- A new command.',
        '',
        '  Its second paragraph.',
        '',
        '  Its third paragraph.',
      ].join('\n'),
    );
    expect(tidied).not.toContain('announce');
  });

  it('keeps any other fenced block', () => {
    const text = KEPT.replace(
      '# Changelog\n',
      '# Changelog\n\n## 1.3.0\n\n### Minor Changes\n\n- abc1234: Run it so.\n  \n  ```sh\n  rehearse compare\n  ```\n',
    );
    expect(changelogSection(tidyChangelog(text, '2026-12-04').text, '1.3.0')).toBe(
      '### Minor Changes\n\n- Run it so.\n\n  ```sh\n  rehearse compare\n  ```',
    );
  });
});

describe('what the release tells the Changesets action', () => {
  it('writes a git-tag event for a release, and an empty file when there was none', () => {
    const folder = mkdtempSync(join(tmpdir(), 'rehearse-release-test-'));
    recordRelease(join(folder, 'none.jsonl'), 'rehearse', null);
    expect(readFileSync(join(folder, 'none.jsonl'), 'utf8')).toBe('');
    recordRelease(join(folder, 'one.jsonl'), 'rehearse', 'v1.0.2');
    expect(JSON.parse(readFileSync(join(folder, 'one.jsonl'), 'utf8'))).toEqual({
      type: 'git-tag',
      tag: 'v1.0.2',
      packageName: 'rehearse',
    });
  });
});

describe("a release's npm dist-tag", () => {
  it('is latest from main, and a name npm can’t read as a version range from a release branch', () => {
    expect(distTagOf('main', '1.2.0')).toBe('latest');
    expect(distTagOf('release/1.x', '1.0.3')).toBe('release-1.x');
  });
});
