import { fn } from 'storybook/test';
import { Badge } from './Badge';

const meta = { title: 'Pieces/Badge', component: Badge, args: { label: 'New', onSeen: fn() } };
export default meta;

export const Primary = {};

export const Warning = { name: 'A warning', args: { label: 'Low stock', tone: 'warning' } };

export const Dated = {
  render: () => <p>Updated {new Date().toISOString().slice(0, 10)}</p>,
};
