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
};

/** A colored circle with a person's initial. Decorative: always show the name next to it. */
export function Avatar({ name, color = "var(--ink)", size = "medium" }: AvatarProps) {
  return (
    <span
      aria-hidden="true"
      className={`grid flex-none place-items-center rounded-full font-bold text-bg ${sizes[size]}`}
      style={{ background: color }}
    >
      {initialOf(name)}
    </span>
  );
}
