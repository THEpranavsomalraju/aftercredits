"use client";

import { useCallback, useState } from "react";

type AvatarPictureProps = {
  /** The address of the picture. */
  src: string;
  /** What the picture is of, for a person who cannot see it. Empty when the name is written beside it. */
  alt?: string;
};

/**
 * A person's profile picture, filling whatever it is put in. Put it over their initial: until the picture is
 * there nothing is drawn, and when it does not come (the person removed it, or the reader may not be shown it)
 * this takes itself away, so the initial stays.
 */
export function AvatarPicture({ src, alt = "" }: AvatarPictureProps) {
  const [failed, setFailed] = useState(false);
  // A picture can fail before the page's script has started, and then nothing is told. So it is asked once.
  // Not loading="lazy": a browser calls a picture it has put off "complete" with no pixels, which reads as failed here.
  const check = useCallback((image: HTMLImageElement | null) => {
    if (image?.complete && image.naturalWidth === 0) setFailed(true);
  }, []);

  if (failed) return null;
  return (
    // A plain <img>, not next/image: the picture is already the one small size that is kept, and next/image
    // would fetch it from the server itself, as nobody, when who is asking decides whether it is sent.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={check}
      src={src}
      alt={alt}
      decoding="async"
      draggable={false}
      onError={() => setFailed(true)}
      className="absolute inset-0 size-full object-cover"
    />
  );
}
