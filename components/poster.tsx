import Image from "next/image";
import Link from "next/link";
import type { Route } from "next";

type PosterProps = {
  title: string;
  year?: number;
  /** The poster image. Without one, the poster is a colored block with the title on it. */
  src?: string;
  /** The block color when there is no image. Any CSS color. */
  color?: string;
  /** Where the poster links to. Without one, the poster is a plain picture. */
  href?: Route;
  /** Tells the browser how wide the poster is drawn, so it picks the right image size. */
  sizes?: string;
};

const frame =
  "relative block aspect-[2/3] overflow-hidden rounded-poster bg-raised ring-1 ring-ink/10 shadow-lg shadow-shadow";

/** A film poster in the 2:3 shape. Its width comes from whatever it is placed in. */
export function Poster({ title, year, src, color, href, sizes = "200px" }: PosterProps) {
  const label = year ? `${title} (${year})` : title;

  const picture = src ? (
    <Image src={src} alt="" fill sizes={sizes} className="object-cover" />
  ) : (
    <span
      className="flex size-full items-end p-2 text-sm leading-tight font-semibold text-ink"
      style={{ background: color }}
    >
      {title}
    </span>
  );

  if (!href) {
    return (
      <span role="img" aria-label={label} className={frame}>
        {picture}
      </span>
    );
  }

  return (
    <Link href={href} aria-label={label} className={`group ${frame}`}>
      {picture}
      {/* The white edge that shows on hover. */}
      <span className="absolute inset-0 rounded-poster transition-shadow duration-150 group-hover:inset-ring-[3px] group-hover:inset-ring-ink" />
    </Link>
  );
}
