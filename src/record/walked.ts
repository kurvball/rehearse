import type { Hidden, Walk, Walked } from '../drive/index.ts';
import {
  DRIVER_NOTE,
  PASSWORD,
  PASSWORD_NOTE,
  PENDING_NOTE,
  TOKEN_NOTE,
  TRIMMED_NOTE,
  UNSEEN,
  UNSEEN_NOTE,
  type FlowHead,
  type Taken,
} from './flow.ts';

export interface FromTheWalk {
  head: Omit<FlowHead, 'name'>;
  taken: Taken[];
  notes: string[];
  failed: number;
  looks: number;
}

const role = (r: string | null) => (r ? { role: r } : {});

function textOf(w: Walked, typed: string, driver: WalkWith): { text: string; note: string | null } {
  const hidden: Record<Hidden, { text: string; note: string }> = {
    password: { text: PASSWORD, note: PASSWORD_NOTE },
    unseen: { text: UNSEEN, note: driver === 'service' ? DRIVER_NOTE : UNSEEN_NOTE },
    token: { text: UNSEEN, note: TOKEN_NOTE },
    pending: { text: UNSEEN, note: PENDING_NOTE },
  };
  return w.hid ? hidden[w.hid] : { text: typed, note: null };
}

type WalkWith = Walk['began']['driver'];

function takenOf(w: Walked, driver: WalkWith): Taken | null {
  const c = w.command;
  switch (c.command) {
    case 'click':
      return { step: { click: c.name, ...role(c.role) }, note: null };
    case 'fill': {
      const { text, note } = textOf(w, c.text, driver);
      return { step: { fill: c.name, ...role(c.role), with: text }, note, fillsIn: w.fillsIn === true };
    }
    case 'type': {
      const { text, note } = textOf(w, c.text, driver);
      return { step: { type: text }, note };
    }
    case 'key':
      return { step: { key: c.key }, note: null };
    case 'snapshot':
      return c.name ? { step: { snapshot: c.name, ...role(c.role) }, note: null } : null;
    default:
      return null;
  }
}

export function fromTheWalk(walk: Walk): FromTheWalk {
  const out: FromTheWalk = {
    head: {
      service: walk.began.service,
      piece: walk.began.piece,
      start: walk.began.start,
      world: walk.began.world,
      person: walk.began.person,
    },
    taken: [],
    notes: walk.began.trimmed ? [TRIMMED_NOTE] : [],
    failed: 0,
    looks: 0,
  };
  for (const w of walk.steps) {
    if (!w.ok) {
      out.failed += 1;
      continue;
    }
    const taken = takenOf(w, walk.began.driver);
    if (taken) out.taken.push(taken);
    else out.looks += 1;
  }
  return out;
}
