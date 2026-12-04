import type { Walk, Walked } from '../drive/index.ts';
import { PASSWORD, PASSWORD_NOTE, type FlowHead, type Taken } from './flow.ts';

export interface FromTheWalk {
  head: Omit<FlowHead, 'name'>;
  taken: Taken[];
  failed: number;
  looks: number;
}

const role = (r: string | null) => (r ? { role: r } : {});

function takenOf(w: Walked): Taken | null {
  const c = w.command;
  const note = w.secret ? PASSWORD_NOTE : null;
  switch (c.command) {
    case 'click':
      return { step: { click: c.name, ...role(c.role) }, note: null };
    case 'fill':
      return { step: { fill: c.name, ...role(c.role), with: w.secret ? PASSWORD : c.text }, note };
    case 'type':
      return { step: { type: w.secret ? PASSWORD : c.text }, note };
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
    failed: 0,
    looks: 0,
  };
  for (const w of walk.steps) {
    if (!w.ok) {
      out.failed += 1;
      continue;
    }
    const taken = takenOf(w);
    if (taken) out.taken.push(taken);
    else out.looks += 1;
  }
  return out;
}
