import type { StageReach } from '../../primitives/index.ts';

export default {
  name: 'Canvas',
  service: 'stage',
  start: '/?s=packages%2Fapi%2Fitems.hurl%23The%20count%20is%20right&m=diff',
  steps: [{ snapshot: 'Canvas', role: 'region' }],
} satisfies StageReach;
