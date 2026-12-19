// Community and support links shown at the top of the About page.
// Leave a link empty to hide it. Fill these in when the accounts exist.

export interface SiteLink {
  label: string;
  url: string;
  blurb: string;
}

export const SITE_LINKS: SiteLink[] = [
  { label: 'Discord', url: '', blurb: 'Chat with other players and designers, report bugs, ask for games.' },
  { label: 'Ko-fi', url: '', blurb: 'Buy us a coffee: one-off tips that keep the site running.' },
  { label: 'Patreon', url: '', blurb: 'Monthly support, with early looks at new games and tools.' },
];

/** Only links that have been filled in, and only https ones. */
export function liveLinks(links: SiteLink[] = SITE_LINKS): SiteLink[] {
  return links.filter((l) => /^https:\/\/\S+$/.test(l.url));
}
