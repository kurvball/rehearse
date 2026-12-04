export const STARTER = `# rehearse.yaml: what this repository has, so a change can be rehearsed before it ships.
# Every block is optional. Delete what you don't have. Reference: the docs' rehearse.yaml page.
version: 1

# The branch production runs. Comparisons use it as the base.
base: main

# Run once in a fresh checkout of a base commit, before anything else.
# prepare: pnpm install --frozen-lockfile --offline

# What can come up. {{port}} is filled with the port; port: auto picks a free one.
services:
  web:
    up: pnpm dev --port {{port}}
    port: auto
    ready: http://127.0.0.1:{{port}}/

# Who you can sign in as. A sign-in command prints {"people": {"name": "token"}}.
# signIn: node scripts/people.mjs
people:
  owner:
    describe: The organisation's owner
    default: true

# Named starting states. A world extends another and adds to it.
worlds:
  empty:
    describe: Nothing but the schema
    default: true
  # one-org:
  #   extends: empty
  #   add: node scripts/seed.mjs one-org --url {{web_url}}

# Fakes for what can't run locally, named in every result.
# standins:
#   ai:
#     replaces: The model provider
#     by: test/fixtures/ai-fake.ts
#     env: { AI_PROVIDER: fake }

# Where the scenarios are. A path starting with ./ is read beside this file; any other, from each checkout.
scenarios:
  pieces: ['src/**/*.stories.tsx']
  flows: ['**/*.flow.yaml']
  calls: ['**/*.hurl']
  files: ['**/*.rehearse.yaml']
`;
