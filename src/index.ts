export { main as runCli } from './cli.ts';
export { findManifest, loadManifest, manifestFrom, hashOf } from './manifest/index.ts';
export { servicesNamedBy, upOrder, withWhatTheyName } from './manifest/index.ts';
export type { Manifest, Service, Person, World, Standin, Kind } from './manifest/index.ts';
export { fill } from './manifest/index.ts';
export { validate, validatorOf, SCHEMAS, SCHEMA_DIR, type SchemaName } from './schema.ts';
export { signedInFrom, scrub, scrubDeep } from './people/index.ts';
export { chainOf } from './worlds/index.ts';
export { readScenarios } from './scenarios/index.ts';
export type { Scenario, ScenarioRef } from './scenarios/index.ts';
export { RehearseError } from './errors.ts';
export { VERSION } from './version.ts';
export { compare, type Comparison, type CompareOptions } from './compare/index.ts';
export { runSide, type SideRun, type SessionOptions } from './run/index.ts';
export type { Observation } from './run/index.ts';
export { affected } from './affected/index.ts';
export { bringUp, bringDown } from './services/index.ts';
export { keepKey, keysOut, withoutKeys, type KeyRow, type KeysOut } from './keys/index.ts';
export {
  defineWorld,
  buildWorld,
  worldChain,
  worldMain,
  type WorldDefinition,
  type WorldContext,
} from './worlds/index.ts';
export { setAsideJson, setAsideText } from './compare/index.ts';
export {
  startLiveTry,
  type LiveTry,
  type LiveTryOptions,
  type Side,
  type SideShown,
  type TryEvent,
} from './live/index.ts';
export {
  recordAnswer,
  stageDown,
  stageState,
  stageUp,
  type AnswerOptions,
  type Speaker,
  type StageShown,
  type StageState,
  type StageStep,
  type StageUpOptions,
  type TryLine,
} from './stage/index.ts';
