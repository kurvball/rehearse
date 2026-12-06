import type { Command } from './command.ts';
import { announce } from './announce.ts';
import { check } from './check.ts';
import { clean } from './clean.ts';
import { compare } from './compare.ts';
import { drive } from './drive.ts';
import { list } from './list.ts';
import { mcp } from './mcp.ts';
import { open } from './open.ts';
import { record } from './record.ts';
import { tryLive } from './try.ts';
import { answer } from './answer.ts';
import { run } from './run.ts';
import { down, up } from './up.ts';
import { inbox } from './inbox.ts';
import { init } from './init.ts';
import { keys } from './keys.ts';
import { people } from './people.ts';
import { services } from './services.ts';
import { stage } from './stage.ts';
import { validate } from './validate.ts';
import { worlds } from './worlds.ts';

export { columns, GLOBAL_BARE, GLOBAL_VALUED, type Context, type Said } from './command.ts';
export { announcementText, NOT_COMPARED, oneLine, type Announcement } from './announce.ts';
export { TOOLS } from './mcp.ts';
export { synopsis, synopsisOf, type Flag, type Word } from './synopsis.ts';
export { camelCase } from './tools.ts';

export const COMMANDS: readonly Command[] = [
  init,
  check,
  services,
  keys,
  people,
  worlds,
  list,
  up,
  down,
  inbox,
  run,
  compare,
  announce,
  drive,
  record,
  tryLive,
  answer,
  stage,
  open,
  clean,
  validate,
  mcp,
];
