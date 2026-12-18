// Where a master's photo is served from; null = show initials.

/** "tg:<file_id>" = a photo sent to the bot, served by the Worker (06-architecture §7.6). */
export function photoAddress(photo: string | null): string | null {
  if (photo?.startsWith("tg:")) return `/media/tg/${encodeURIComponent(photo.slice(3))}`;
  return photo?.startsWith("/") ? photo : null;
}
