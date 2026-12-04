// The release the site documents: the version in Rehearse's package.json when the docs build, which is the release's
// tag on GitHub Pages (docs.yml builds from it).
import pkg from '../../package.json';

export const version: string = pkg.version;
