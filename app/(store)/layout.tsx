import { Suspense } from "react";
import { getSiteSettings } from "@/lib/settings";
import { DesktopNav } from "@/components/store/DesktopNav";
import { MobileNav } from "@/components/store/MobileNav";
import { NavigationProgress } from "@/components/navigation-progress";

// Title, description and favicon come from the root layout's generateMetadata.

export default async function StoreLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const settings = await getSiteSettings();

  return (
    <div className="min-h-screen flex flex-col">
      {/* useSearchParams inside needs a Suspense boundary so pages can be pre-built */}
      <Suspense fallback={null}>
        <NavigationProgress />
      </Suspense>
      <DesktopNav settings={settings} />
      <main className="flex-1 pb-20 md:pb-0">
        {children}
      </main>
      <MobileNav />
    </div>
  );
}
