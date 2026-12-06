export const NOT_YET_ON_WINDOWS: Readonly<Record<string, readonly string[]>> = {
  'test/announce.test.ts': [
    'rehearse announce --draft > proposes the scenarios that changed without saying so, each with what changed first',
  ],
  'test/browser.test.ts': [
    'flows through a service’s own driver > bring the app up afresh for the first flow too, when another kind used it first',
  ],
  'test/checkout.test.ts': [
    'preparing a base checkout > seeds it from the newest prepared checkout with the same lockfile, so prepare has little left to do',
    'preparing a base checkout > prepares from nothing when the manifest turns seeding off',
    'preparing a base checkout > prepares from nothing when the lockfile changed',
    'preparing a base checkout > prepares again from nothing when prepare fails on what was seeded',
  ],
  'test/compare.test.ts': [
    'announcements from changesets > reads the rehearse: lines of the changesets the change adds, with each one’s why',
    'rehearse compare, on the shop > sorts each scenario into its verdict, and reads the base from the cache the second time',
    'rehearse compare, on the shop > compares only what a change reaches with --affected',
    'what the phase 2 review found > a folder named like the base ref never stands in for it',
    'what the second review found > runs and caches scenarios that share a service as a group, so one run alone never misleads a comparison',
    'what the phase 5 review found > writes the manifest’s folder the same on both sides when it sits in the checkout',
    'what the phase 5 review found > writes a folder the same on both sides when a sentence ends on it',
    'where a comparison is kept > keeps a comparison of a few scenarios beside the whole one, never in its place',
  ],
  'test/contract.test.ts': [
    'a contract scenario > whose output and definition change together is unsaid until something announces it',
    'a contract scenario > stays one when the change takes contract: true away',
    'a contract scenario > is not one by default: editing a scenario still says its change',
    'a contract’s protection, moved out of the way > counts an edit that blanks the output as a change to announce',
    'a contract’s protection, moved out of the way > counts new set-aside rules in rehearse.yaml as a change to every contract, and to nothing else',
    'a contract’s protection, moved out of the way > needs an announcement for a contract that is gone from the head, as a rename leaves it',
    'a contract’s protection, moved out of the way > leaves a rename of an ordinary scenario as it was',
  ],
  'test/detect-review.test.ts': [
    'rehearse init --detect, where a folder’s name holds glob characters > escapes them in every kind’s glob, so check reads every scenario',
    'rehearse init --detect, with odd names > keeps a folder name with a newline in its value, and on one line in a comment',
  ],
  'test/detect.test.ts': [
    'rehearse init --detect, in a Vite app with stories > writes its dev server on a free port and its stories as pieces, with the preview',
    'rehearse init --detect, in an API with calls > gives a first real comparison with no hand edits',
    'rehearse init --detect, in a pnpm monorepo > writes one service per app, builds what they use, and says what it left out',
    'rehearse init --detect, where there is little to find > leaves out calls no service answers, as the adopt guide shows on the shop',
  ],
  'test/file.test.ts': [
    'a zip output, entry by entry > compares only that a skipped entry is there, and reads an archive inside the archive',
    'a JSON output, as a command’s contract > sets aside the keys its scenario names, and still compares the rest',
  ],
  'test/gate.test.ts': [
    'rehearse compare --gate > answers as a gate: not ok, findings on their lines, the block to announce what was meant',
    'rehearse compare --gate > is ok once what changed was said',
    'annotations for scenarios read beside the manifest > land on the same files whichever checkout the head is',
  ],
  'test/grammar.test.ts': [
    'what drive start keeps for the next command > is readable only by this user, since it holds the daemon’s secret',
  ],
  'test/inert.test.ts': [
    'files whose change reaches no scenario on its own > never counts the manifest or a scenario file as inert, whatever the list says',
  ],
  'test/keys.test.ts': [
    'a service with keys > gets each as it starts, and no file Rehearse keeps, nor its log, holds one',
    'a service with keys > is not started when a key is missing, and says how to add it',
    'a service with keys > is refused a key that looks live, or is too short, and a live reference is never read',
    'a service with keys > keeps it out of what Rehearse says when the service stops before it is ready',
    'keys, wherever the service runs > are known to a process that finds the service already up, so it keeps them out too',
    'keys, wherever the service runs > are kept out of what the log says, even when the end of the log cuts through one',
    "keys, wherever the service runs > reach only up: not its ready command or its down; and its up again when it's restarted",
    'keys, wherever the service runs > are kept out of an observation of a page that shows one',
    "this computer's key store > is the keychain on a Mac, under rehearse and the key’s name",
    "this computer's key store > is the Secret Service on Linux",
    'rehearse keys > lists each key, where it comes from and who gets it, and checks each when asked',
    'rehearse keys > adds a key to this computer from what is typed or piped, and refuses one that looks live',
  ],
  'test/mcp.test.ts': [
    'each tool answers as its command does > a cancelled compare stops what it brought up, as Ctrl-C does',
  ],
  'test/parallel.test.ts': ['--parallel > runs groups that share no service at the same time'],
  'test/reach.test.ts': [
    'the stage page’s reach scripts, as flows on Rehearse’s own stage > reaches scenario',
  ],
  'test/record-edges.test.ts': [
    'Ctrl-C while a recording ends > waits until the flow is written, however often it is pressed',
  ],
  'test/record.test.ts': [
    'rehearse record, as a person > keeps a step whose role and name more than one element has, and says so at its line',
  ],
  'test/stage-background.test.ts': [
    'a stage in the background > starts one stage at a time, and stops one that is still starting',
  ],
  'test/stage.test.ts': [
    'the stage’s API > lists every scenario with its verdict, grouped by area, with the people and worlds',
    'the stage’s API > gives a scenario with both observations and its comparison',
    'the stage’s API > keeps a person’s try, as the try schema says',
    'the stage’s API > runs and compares one scenario at a time, however many are asked for at once, and one compared doesn’t stand for the whole repository',
    'the stage, with pieces and flows > shows what was compared when only some scenarios were',
    'the stage’s Compare, with an announcement > passes --announce and --said on, and the page says why it changed',
    'the stage’s Compare, with an announcement > reads the default announcement when it is given none, as rehearse compare does',
    'the stage, in a browser > finds a scenario, shows its Diff and verdict, records Works with a note, and shows what a failing scenario did, not an error',
  ],
  'test/static-public.test.ts': [
    'what a public static copy holds > copies an unchanged tracked input as plain text and a real screenshot from a run, and nothing untracked, changed, logged, outside or posing as an image',
    'what a public static copy holds > keeps an image as it is, and scrubs a file published as text, naming its folder by what it publishes',
    'what a public static copy holds > turns anyone’s home, the home folder and the checkouts, however they are written, into placeholders',
    'what a public static copy holds > turns paths into placeholders in why a scenario didn’t run and in the line too',
    'what a public static copy holds > leaves an earlier copy as it was when the page isn’t built',
  ],
  'test/static.test.ts': [
    'the static copy, served under a sub-path, in a browser > lists every scenario with its verdict, shows a Diff, a why and a failure, says it is a copy, and never asks a server',
  ],
  'test/try-background.test.ts': [
    'a live try in the background > brings down what it was opening when the start is interrupted, as a cancelled MCP call does',
  ],
};
