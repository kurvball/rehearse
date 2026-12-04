// The release the site documents: the version in Rehearse's package.json when the docs build, which is the release's
// tag on GitHub Pages (docs.yml builds from it), and the tarball that release attaches.
import pkg from '../../package.json';

export const version: string = pkg.version;

export const tarball = `https://github.com/kurvball/rehearse/releases/download/v${version}/kurvball-rehearse-${version}.tgz`;
