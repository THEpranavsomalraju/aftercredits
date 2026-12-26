import { AvatarPicture } from "@/components/avatar-picture";
import { initialOf } from "@/lib/profile/details";

const sizes = {
  small: "size-6 text-xs",
  medium: "size-9 text-sm",
  large: "size-[46px] text-sm",
  /** The mark at the top of a person's own profile. */
  mark: "size-[46px] text-xl",
};

type AvatarProps = {
  /** The person's name. The avatar shows its first letter. */
  name: string;
  /** The person's own color. Any CSS color. */
  color?: string;
  size?: keyof typeof sizes;
  /**
   * The address of the person's profile picture: pictureAddress() in lib/profile/picture-wire.ts. Left out for
   * a person with none. The initial is drawn under it, so it shows until the picture is there, and stays when
   * the picture does not come.
   */
  picture?: string;
};

/**
 * A person's mark: their profile picture when they have one, on a colored circle with their initial.
 * Decorative: always show the name next to it. The circle is one size whatever is in it, so nothing moves when
 * a picture arrives.
 */
export function Avatar({ name, color = "var(--ink)", size = "medium", picture }: AvatarProps) {
  return (
    <span
      aria-hidden="true"
      className={`relative grid flex-none place-items-center overflow-hidden rounded-full font-bold text-bg ${sizes[size]}`}
      style={{ background: color }}
    >
      {initialOf(name)}
      {/* The key starts it again for another picture, so one that did not come is not held against the next. */}
      {picture && <AvatarPicture key={picture} src={picture} />}
    </span>
  );
}
