import type { Command } from './command.ts';
import { check } from './check.ts';
import { clean } from './clean.ts';
import { compare } from './compare.ts';
import { drive } from './drive.ts';
import { list } from './list.ts';
import { open } from './open.ts';
import { run } from './run.ts';
import { down, up } from './up.ts';
import { init } from './init.ts';
import { people } from './people.ts';
import { services } from './services.ts';
import { stage } from './stage.ts';
import { validate } from './validate.ts';
import { worlds } from './worlds.ts';

export { columns, GLOBAL_BARE, GLOBAL_VALUED, type Context, type Said } from './command.ts';

export const COMMANDS: readonly Command[] = [
  init,
  check,
  services,
  people,
  worlds,
  list,
  up,
  down,
  run,
  compare,
  drive,
  stage,
  open,
  clean,
  validate,
];
