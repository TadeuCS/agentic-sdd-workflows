export type Route = { name: 'runs' } | { name: 'workers' } | { name: 'run'; id: string };

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '');
  if (path === '/workers') return { name: 'workers' };
  const match = /^\/runs\/([^/]+)$/.exec(path);
  return match ? { name: 'run', id: decodeURIComponent(match[1] as string) } : { name: 'runs' };
}
