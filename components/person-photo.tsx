import Image from "next/image";
import { TMDB_PHOTO_SIZE, TMDB_PHOTO_SIZE_SMALL } from "@/lib/config";
import { initialsOf } from "@/lib/films/crew";
import { tmdbImageUrl } from "@/lib/tmdb/image";

type PersonPhotoProps = {
  /** The person's name. Without a photo, the box shows its initials. */
  name: string;
  /** The path of their photo on TMDB: "/abc.jpg". Missing when TMDB has none. */
  photoPath?: string;
  /** Tells the browser how wide the photo is drawn, so it picks the right image size. */
  sizes: string;
  /** Set this for a photo drawn no wider than 60 pixels, so the smaller of TMDB's two sizes is asked for. */
  small?: boolean;
  /** Set this when the person's name is written beside the photo, so it is not read out twice. */
  nameBeside?: boolean;
  /** Set this for a photo at the top of a page. Any other waits until the person scrolls near it. */
  eager?: boolean;
};

// The same faint light edge as a poster, so a dark photo still has an outline against the dark page.
const frame =
  "@container relative block aspect-[2/3] overflow-hidden rounded-poster bg-raised " +
  "after:pointer-events-none after:absolute after:inset-0 after:rounded-poster after:inset-ring after:inset-ring-ink/10";

/**
 * A photo of a film person in the 2:3 shape TMDB's photos have, so no face is cropped. Its width comes from whatever
 * it is placed in, and the box is that shape before the photo arrives, so nothing moves.
 * A person with no photo gets their initials in the same box.
 */
export function PersonPhoto({ name, photoPath, sizes, small = false, nameBeside = false, eager = false }: PersonPhotoProps) {
  if (photoPath) {
    return (
      <span className={frame}>
        <Image
          src={tmdbImageUrl(photoPath, small ? TMDB_PHOTO_SIZE_SMALL : TMDB_PHOTO_SIZE)}
          alt={nameBeside ? "" : name}
          fill
          sizes={sizes}
          loading={eager ? "eager" : "lazy"}
          className="object-cover"
        />
      </span>
    );
  }

  const initials = (
    // The letters grow with the box.
    <span className="grid size-full place-items-center text-[34cqw] leading-none font-semibold tracking-wide text-soft select-none">
      {initialsOf(name)}
    </span>
  );
  return nameBeside ? (
    <span aria-hidden="true" className={frame}>
      {initials}
    </span>
  ) : (
    <span role="img" aria-label={name} className={frame}>
      {initials}
    </span>
  );
}
