// CLI used by release.bash. Reads commits from git; changes nothing itself.
//   node scripts/release-cli.mjs changelog <version> <previousTag> <repoUrl> [head]
// An empty <previousTag> means "all history"; [head] defaults to HEAD.
import { commitsSince } from './git-commits.mjs';
import { renderChangelogEntry } from './release-lib.mjs';

const [command, version, previousTag = '', repoUrl, head = 'HEAD'] = process.argv.slice(2);

if (command !== 'changelog' || !version || !repoUrl) {
  console.error('usage: release-cli.mjs changelog <version> <previousTag> <repoUrl> [head]');
  process.exit(2);
}
const date = new Date().toISOString().slice(0, 10);
const commits = commitsSince(previousTag, head);
process.stdout.write(renderChangelogEntry({ version, previousTag, date, repoUrl, commits }));
