import type { ReachScript } from '@robin/flows';

export default {
  name: 'Settings',
  service: 'desk',
  steps: [
    { click: 'Ask before closing', role: 'switch' },
    { snapshot: 'Ask before closing', role: 'switch' },
  ],
} satisfies ReachScript;
