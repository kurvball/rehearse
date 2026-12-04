import { useArgs } from 'storybook/preview-api';
import './preview.css';

const readsArgsThroughStorybooksHook = (Story: () => unknown) => {
  const [args] = useArgs();
  return (
    <main data-tone={String((args as { tone?: string }).tone ?? 'plain')}>
      <Story />
    </main>
  );
};

export const decorators = [readsArgsThroughStorybooksHook];

export const parameters = { layout: 'centered' };
