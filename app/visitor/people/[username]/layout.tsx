import type { Route } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { joinAddress } from "@/lib/auth/paths";
import { APP_NAME } from "@/lib/config";
import { personAddress } from "@/lib/people/shown";

const signInClass = "flex min-h-11 items-center font-medium text-soft transition-colors duration-150 ease-out hover:text-ink";

// The bar at the top of a person's public page: the site's name, and the way in. Sign-in comes back to this
// person's page, where a signed-in reader gets the whole of it.
export default function VisitorPersonLayout({ children, params }: LayoutProps<"/visitor/people/[username]">) {
  return (
    <>
      <header className="relative z-10">
        <div className="mx-auto flex h-[68px] w-full max-w-[1120px] items-center gap-6 px-4">
          <Link href="/join" prefetch={false} className="mr-auto flex min-h-11 items-center text-[21px] font-bold tracking-tight">
            {APP_NAME}
          </Link>
          {/* Whose page this is, is only known per request. Until then the link leads to sign-in alone. */}
          <Suspense fallback={<SignIn href="/join" />}>
            <SignInAndBack params={params} />
          </Suspense>
        </div>
      </header>
      <div id="content" tabIndex={-1} className="flex flex-1 flex-col">
        {children}
      </div>
    </>
  );
}

async function SignInAndBack({ params }: Pick<LayoutProps<"/visitor/people/[username]">, "params">) {
  return <SignIn href={joinAddress(personAddress((await params).username))} />;
}

function SignIn({ href }: { href: Route }) {
  return (
    <Link href={href} prefetch={false} className={signInClass}>
      Sign in
    </Link>
  );
}
