import type { StageReach } from '../../primitives/index.ts';

export default {
  name: 'List',
  service: 'stage',
  start: '/',
  steps: [
    { click: 'Find a scenario', role: 'searchbox' },
    { type: 'weekly' },
    { snapshot: 'Scenarios', role: 'navigation' },
  ],
} satisfies StageReach;
