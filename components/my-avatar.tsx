"use client";

import { Avatar } from "@/components/avatar";
import { pictureAddress } from "@/lib/profile/picture-wire";
import { useMyProfile } from "@/lib/profile/use-profile";

/** The reader's own mark beside something of theirs that is headed "You": their picture when they have one, on the "Y". */
export function MyAvatar() {
  const { details, picture } = useMyProfile();
  return <Avatar name="You" picture={details ? pictureAddress(details.username, picture) : undefined} />;
}
