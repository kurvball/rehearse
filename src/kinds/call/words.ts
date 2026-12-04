export const HURL_WORDS = {
  section: (name: string) => `[${name}] isn’t read by Rehearse: it reads Hurl’s plain part`,
  option: (name: string) => `the option ${name} isn’t read by Rehearse`,
  query: (what: string) => `the query “${what}” isn’t read by Rehearse`,
  filter: (name: string) => `the filter ${name} isn’t read by Rehearse`,
  predicate: (what: string) => `the predicate in “${what}” isn’t read by Rehearse`,
  value: (what: string) => `Rehearse can’t read the value ${what}`,
  body: (kind: string) => `a ${kind} body isn’t read by Rehearse`,
  line: 'Rehearse can’t read this line as Hurl’s plain part',
  keyValue: 'a line here is key: value',
  capture: 'a capture is name: query',
  twice: (name: string, first: number) => `two calls are named “${name}” (the first at line ${first})`,
  unclosed: 'a string or a body here is never closed',
  noValue: (name: string) => `{{${name}}} has no value`,
  noOne: (who: string, named: readonly string[]) =>
    named.length
      ? `No one to send as ${who}: the sign-in named ${named.join(', ')}.`
      : `No one to send as ${who}: no one is signed in.`,
  noCapture: (name: string) => `capture ${name}`,
  aValue: 'a value',
  nothing: '(nothing there)',
  notJson: 'the body is not JSON',
  count: 'count needs a collection',
  unreached: (why: string) => `It didn’t answer: ${why}`,
} as const;
