import { mailDir, listen } from './smtp.ts';

const port = Number(process.argv[2]);
const scratch = process.env.REHEARSE_SCRATCH;
if (!Number.isInteger(port) || port <= 0 || !scratch) {
  process.stderr.write('Rehearse starts its inbox as a service, with a port and REHEARSE_SCRATCH.\n');
  process.exit(2);
}
await listen(port, mailDir(scratch));
process.stdout.write(`Rehearse's inbox is listening on 127.0.0.1:${port}\n`);
