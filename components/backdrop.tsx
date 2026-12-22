import Image from "next/image";

/**
 * A wide still from the film, faded into the page behind the top of a screen.
 * Put it inside a box with the classes "relative isolate".
 */
export function Backdrop({ src }: { src: string }) {
  return (
    <div aria-hidden="true" className="absolute inset-x-0 top-0 -z-10 h-[min(520px,100%)] overflow-hidden">
      <Image src={src} alt="" fill priority sizes="100vw" className="object-cover opacity-60" />
      <div className="absolute inset-0 bg-linear-to-b from-bg/40 via-bg/70 to-bg" />
    </div>
  );
}
