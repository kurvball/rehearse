import type { StageReach } from '../../primitives/index.ts';

export default {
  name: 'Try',
  service: 'stage',
  start: '/?s=packages%2Freport%2Fweekly.rehearse.yaml&m=diff',
  steps: [
    { click: 'Works', role: 'button' },
    { click: 'A note', role: 'textbox' },
    { type: 'Two decimals read better.' },
    { click: 'Save', role: 'button' },
    { snapshot: 'Earlier tries', role: 'list' },
  ],
} satisfies StageReach;
