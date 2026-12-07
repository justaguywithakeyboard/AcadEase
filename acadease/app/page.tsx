import { Suspense } from "react";
import { apiFetch, type SyllabusCourseSummary, type TopicDeptCode } from "@/lib/api";
import { HomeDashboard } from "@/components/home-dashboard";
import { Skeleton } from "@/components/ui/skeleton";

async function HomeContent({
  searchParams,
}: {
  searchParams: Promise<{ dept?: string }>;
}) {
  const sp = await searchParams;
  const initialDept: TopicDeptCode =
    sp.dept?.trim().toUpperCase() === "AIML" ? "AIML" : "CSE";
  const data = await apiFetch<{ courses: SyllabusCourseSummary[] }>(
    `/api/topics/courses?dept=${initialDept}`,
  );
  return <HomeDashboard initialDept={initialDept} initialCourses={data.courses} />;
}

export default function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ dept?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <Skeleton className="h-44 w-full rounded-2xl" />
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <Skeleton className="h-52 w-full rounded-xl" />
            <Skeleton className="h-52 w-full rounded-xl" />
            <Skeleton className="h-52 w-full rounded-xl" />
          </div>
        </div>
      }
    >
      <HomeContent searchParams={searchParams} />
    </Suspense>
  );
}
