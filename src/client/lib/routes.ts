/** Every in-app path is built here so links and route patterns cannot drift apart. */
export const paths = {
  home: '/',
  agents: '/agents',
  channels: '/channels',
  packs: '/packs',
  billing: '/billing',
  wizard: '/wizard',
  conversations: '/conversations',
  settings: '/settings',
  conversation: (id: string): string => `/conversations/${encodeURIComponent(id)}`,
  live: (id: string): string => `/conversations/${encodeURIComponent(id)}/live`,
  unshared: (id?: string): string => (id ? `/unshared?c=${encodeURIComponent(id)}` : '/unshared'),
} as const;

export const patterns = {
  conversation: '/conversations/:id',
  live: '/conversations/:id/live',
  unshared: '/unshared',
} as const;

/** The link someone else would open to read a shared conversation. */
export function shareUrl(origin: string, id: string): string {
  return `${origin}${paths.conversation(id)}`;
}
