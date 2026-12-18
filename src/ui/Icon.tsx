/** Minimal inline icon set (24×24, 1.5px hairline stroke). No icon font, no CDN. */
const PATHS: Record<string, string> = {
  queue: 'M4 6h16M4 12h16M4 18h10',
  shield: 'M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3zM9 12l2 2 4-4',
  brief: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6',
  book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 21V5M8 7h7',
  alert: 'M12 4l9 16H3zM12 10v4M12 17.5v.01',
  octagon: 'M8.5 3h7L21 8.5v7L15.5 21h-7L3 15.5v-7zM12 8v5M12 16.5v.01',
  check: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.5 12.5l2.5 2.5 4.5-5',
  dashed: 'M12 3a9 9 0 0 1 3 .5M19 6.3a9 9 0 0 1 1.7 3.2M21 13.5a9 9 0 0 1-1.6 3.4M16.5 19.8a9 9 0 0 1-3.4 1.1M9.5 20.6a9 9 0 0 1-3.1-1.6M4.2 16.6A9 9 0 0 1 3 13M3.3 9.5a9 9 0 0 1 1.8-3.2M7.7 4.1A9 9 0 0 1 9 3.5',
  database: 'M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3zM4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6',
  back: 'M15 6l-6 6 6 6',
  chevron: 'M9 6l6 6-6 6',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM3 21v-1a6 6 0 0 1 12 0v1M16 3.5a4 4 0 0 1 0 7.5M21 21v-1a6 6 0 0 0-4-5.6',
  gauge: 'M4 16a8 8 0 1 1 16 0M12 16l4-5M12 16v.01',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  scale: 'M12 3v18M7 21h10M5 7h14M5 7l-3 7a4 4 0 0 0 6 0zM19 7l-3 7a4 4 0 0 0 6 0z',
  rewind: 'M11 7l-6 5 6 5zM19 7l-6 5 6 5z',
  reset: 'M4 12a8 8 0 1 0 2.3-5.7M4 4v4h4',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  send: 'M4 12l16-8-6 16-2.5-6.5z',
  x: 'M6 6l12 12M18 6L6 18',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 7.5v.01',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  sigma: 'M18 5H7l6 7-6 7h11',
  trend: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  doc: 'M6 3h9l4 4v14H6zM9 12h7M9 16h5',
  stop: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9 9h6v6H9z',
};

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16, className, title }: { name: IconName; size?: number; className?: string; title?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
    >
      {title && <title>{title}</title>}
      <path d={PATHS[name]} />
    </svg>
  );
}
