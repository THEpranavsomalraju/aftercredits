import Link from "next/link";
import { personAddress } from "@/lib/people/shown";

type PersonNameProps = {
  /** The name as it is shown. With `hasPage` it is their username. */
  name: string;
  /** What to show in place of the username: the name a person typed. The link still goes by `name`. */
  label?: string;
  /** True when this is a person with a profile to open, at /@name. A made-up person on a copy with no database has none. */
  hasPage?: boolean;
  className?: string;
};

/** A person's name wherever the site names someone: a link to their profile when they have one, and plain text when not. */
export function PersonName({ name, label = name, hasPage = false, className = "" }: PersonNameProps) {
  if (!hasPage) return <span className={className}>{label}</span>;
  return (
    <Link href={personAddress(name)} className={`rounded-xs underline-offset-4 hover:underline ${className}`}>
      {label}
    </Link>
  );
}
