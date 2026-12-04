import type { StageReach } from '../../primitives/index.ts';

export default {
  name: 'Scenario',
  service: 'stage',
  start: '/?s=packages%2Fapi%2Fitems.hurl%23The%20count%20is%20right&m=diff',
  steps: [
    { click: 'Head', role: 'button' },
    { snapshot: 'What to show', role: 'group' },
  ],
} satisfies StageReach;
