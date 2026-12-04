export interface Flag {
  name: string;
  value: string | null;
  repeatable: boolean;
}

export interface Word {
  name: string;
  shown: string;
  optional: boolean;
  repeating: boolean;
}

const VALUE = /^[ =](<[^>]+>|[a-z]+(?:\|[a-z]+)*)/;
const REPEATS = /^\]?…/;

export function synopsis(line: string, valued: (flag: string) => boolean): { flags: Flag[]; words: Word[] } {
  const flags: Flag[] = [];
  const words: Word[] = [];
  const token = /--([a-z][a-z-]*)|<([^>]+)>/g;
  for (let m = token.exec(line); m; m = token.exec(line)) {
    const before = line.slice(0, m.index);
    const depth = (before.match(/\[/g)?.length ?? 0) - (before.match(/\]/g)?.length ?? 0);
    if (m[1]) {
      const value = VALUE.exec(line.slice(token.lastIndex));
      const takes = value && valued(m[1]) ? value[1]! : null;
      if (takes) token.lastIndex += value![0].length;
      const repeatable = REPEATS.test(line.slice(token.lastIndex));
      if (!flags.some((f) => f.name === m[1])) flags.push({ name: m[1], value: takes, repeatable });
    } else {
      const repeating = REPEATS.test(line.slice(token.lastIndex));
      words.push({ name: m[2]!, shown: `<${m[2]}>${repeating ? '…' : ''}`, optional: depth > 0, repeating });
    }
  }
  return { flags, words };
}

export const synopsisOf = (usage: string, valued: readonly string[]) =>
  synopsis(usage.split('\n')[0]!, (flag) => valued.includes(flag));
