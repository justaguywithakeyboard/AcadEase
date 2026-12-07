import { Suspense } from "react";
import { notFound } from "next/navigation";
import { apiFetch, type CourseDetailResponse } from "@/lib/api";
import { CourseStudio } from "@/components/course-studio";
import { Skeleton } from "@/components/ui/skeleton";

async function CourseContent({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ dept?: string }>;
}) {
  const { code } = await params;
  const sp = await searchParams;
  const deptSuffix = sp.dept ? `?dept=${encodeURIComponent(sp.dept)}` : "";
  let data: CourseDetailResponse;
  try {
    data = await apiFetch<CourseDetailResponse>(
      `/api/topics/courses/${encodeURIComponent(code)}${deptSuffix}`,
    );
  } catch {
    notFound();
  }
  return <CourseStudio initialData={data} />;
}

export default function CoursePage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ dept?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <Skeleton className="h-40 w-full rounded-2xl" />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Skeleton className="h-28 w-full rounded-xl" />
            <Skeleton className="h-28 w-full rounded-xl" />
            <Skeleton className="h-28 w-full rounded-xl" />
          </div>
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      }
    >
      <CourseContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}
