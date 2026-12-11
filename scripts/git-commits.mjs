import { execFileSync } from 'node:child_process';

// The commits in `tag..head`; an empty tag means all history up to `head`.
export function commitsSince(tag, head = 'HEAD') {
  const range = tag ? `${tag}..${head}` : head;
  const raw = execFileSync('git', ['log', '--format=%H%x1f%s%x1f%b%x1e', range, '--'], {
    encoding: 'utf8',
  });
  return raw
    .split('\x1e')
    .map((record) => record.trim())
    .filter(Boolean)
    .map((record) => {
      const [hash, subject, body = ''] = record.split('\x1f');
      return { hash, subject, body };
    });
}
