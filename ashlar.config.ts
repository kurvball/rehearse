import { defineConfig } from '@kurvball/ashlar';

// Rehearse is one web app in src/: the CLI and the stage's server on the main side, each folder a service area, and
// the stage's page in src/stage/client on the renderer side. The page's screens are features, in features/; they talk
// to the server only through client/, with fetch as its bridge, and build on primitives/. client/ and primitives/ are
// listed as areas too, so a feature reaches them through their index.ts and not through src/stage. DECISIONS.md says
// why the layout is this way.
export default defineConfig({
  include: ['src', 'test', 'scripts'],
  apps: [
    {
      root: 'src',
      stack: 'web',
      main: ['.'],
      areas: ['*', 'stage/client/client', 'stage/client/primitives'],
      renderer: ['stage/client'],
      features: ['stage/client/features/*'],
      client: ['stage/client/client'],
      primitives: ['stage/client/primitives'],
      bridge: { global: 'fetch' },
    },
  ],
  onboard: { owner: '@daguenette' },
});
