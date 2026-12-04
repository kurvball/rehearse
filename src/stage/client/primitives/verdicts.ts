const VERDICTS: Readonly<Record<string, string>> = {
  same: 'As on the base',
  said: 'Changed and said so',
  unsaid: 'Changed without saying so',
  new: 'New',
  fails: 'Fails on the head',
};

export const verdictWords = (verdict: string): string => VERDICTS[verdict] ?? verdict;
