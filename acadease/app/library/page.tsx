import { Suspense } from "react";
import { apiFetch, type LibraryCommunity } from "@/lib/api";
import { LibraryExplorer } from "@/components/library-explorer";
import { Skeleton } from "@/components/ui/skeleton";

async function LibraryContent() {
  const data = await apiFetch<{ communities: LibraryCommunity[] }>("/api/library/browse");
  return <LibraryExplorer initialCommunities={data.communities} />;
}

export default function LibraryPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <Skeleton className="h-16 w-full rounded-xl" />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-24 w-full rounded-xl" />
          </div>
        </div>
      }
    >
      <LibraryContent />
    </Suspense>
  );
}
