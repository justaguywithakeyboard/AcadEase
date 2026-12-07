"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  FileText,
  Layers,
  Search,
  Sparkles,
  Target,
  X,
} from "lucide-react";
import { PdfLinkActions } from "@/components/pdf-link-actions";
import {
  apiFetch,
  type MappedQuestion,
  type SyllabusCourseSummary,
  type TopicDeptCode,
} from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { BloomBadge, BloomDistributionBar, SourceBadge } from "@/components/bloom-badges";
import { cn } from "@/lib/utils";

const DEPT_META: Record<TopicDeptCode, { label: string; fullName: string; chips: string[] }> = {
  CSE: {
    label: "CSE · 2nd Year",
    fullName: "Computer Science & Engineering",
    chips: ["AVL tree", "Normalization", "Deadlock", "Dijkstra", "TCP", "Exception handling"],
  },
  AIML: {
    label: "AIML · 2nd Year",
    fullName: "Artificial Intelligence & Machine Learning",
    chips: ["Decision tree", "Linear regression", "Eigenvalues", "Pandas", "Markov chain", "Dynamic programming"],
  },
};

export function HomeDashboard({
  initialDept,
  initialCourses,
}: {
  initialDept: TopicDeptCode;
  initialCourses: SyllabusCourseSummary[];
}) {
  const [activeDept, setActiveDept] = useState<TopicDeptCode>(initialDept);
  const [coursesByDept, setCoursesByDept] = useState<Partial<Record<TopicDeptCode, SyllabusCourseSummary[]>>>({
    [initialDept]: initialCourses,
  });
  const [loadingDept, setLoadingDept] = useState(false);
  const [deptError, setDeptError] = useState<string | null>(null);
  const [semesterFilter, setSemesterFilter] = useState<"all" | 3 | 4>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<MappedQuestion[] | null>(null);
  const [revisedMap, setRevisedMap] = useState<Record<string, number>>({});

  const courses = useMemo(
    () => coursesByDept[activeDept] ?? [],
    [coursesByDept, activeDept],
  );

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      try {
        const next: Record<string, number> = {};
        for (const c of courses) {
          const raw = localStorage.getItem(`acadease:revised:${c.course_code}`);
          if (raw) {
            const arr = JSON.parse(raw) as string[];
            next[c.course_code] = Array.isArray(arr) ? arr.length : 0;
          }
        }
        setRevisedMap(next);
      } catch {
        // ignore storage errors
      }
    });
    return () => {
      active = false;
    };
  }, [courses]);

  const loadDeptCourses = async (nextDept: TopicDeptCode) => {
    setLoadingDept(true);
    setDeptError(null);
    try {
      const res = await apiFetch<{ courses: SyllabusCourseSummary[] }>(
        `/api/topics/courses?dept=${nextDept}`,
      );
      setCoursesByDept((prev) => ({ ...prev, [nextDept]: res.courses }));
    } catch {
      setDeptError(`Could not load ${nextDept} courses from API. Please try again.`);
    } finally {
      setLoadingDept(false);
    }
  };

  const handleDeptChange = async (nextDept: TopicDeptCode) => {
    if (nextDept === activeDept || loadingDept) return;
    setActiveDept(nextDept);
    setSemesterFilter("all");
    setDeptError(null);
    if (searchQuery.trim().length >= 2) {
      setSearching(true);
      setSearchResults(null);
    }
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", nextDept === "AIML" ? "/?dept=AIML" : "/");
    }
    if (!coursesByDept[nextDept]) {
      await loadDeptCourses(nextDept);
    }
  };

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await apiFetch<{ questions: MappedQuestion[] }>(
          `/api/topics/search?dept=${activeDept}&q=${encodeURIComponent(trimmed)}&limit=20`,
        );
        setSearchResults(res.questions);
      } catch {
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    }, 280);
    return () => clearTimeout(timer);
  }, [searchQuery, activeDept]);

  const filteredCourses = useMemo(() => {
    if (semesterFilter === "all") return courses;
    return courses.filter((c) => c.semester === semesterFilter);
  }, [courses, semesterFilter]);

  const totals = useMemo(() => {
    return courses.reduce(
      (acc, c) => {
        acc.questions += c.question_count;
        acc.papers += c.papers_used_count;
        acc.topicsCovered += c.leaf_topics_covered;
        acc.topicsTotal += c.leaf_topics_total;
        return acc;
      },
      { questions: 0, papers: 0, topicsCovered: 0, topicsTotal: 0 },
    );
  }, [courses]);

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Hero Banner */}
      <section className="rounded-2xl bg-gradient-to-br from-indigo-950 via-slate-900 to-indigo-900 text-white p-5 sm:p-8 shadow-md border border-indigo-800/40">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-indigo-200 text-xs font-medium">
              <Sparkles className="size-3.5" />
              CSE &amp; AIML 2nd Year · Syllabus-Mapped PYQ Intelligence
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              Prepare smarter with topic-grouped past papers
            </h1>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
              AcadEase maps Semester End question papers onto your exact {activeDept} syllabus—surfacing
              high-yield topics, Bloom&apos;s Taxonomy levels (L1–L6), Course Outcomes, and
              CIE-ready unit filters.
            </p>
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <div className="inline-flex items-center bg-white/10 p-1 rounded-xl border border-white/15">
                {(["CSE", "AIML"] as const).map((dept) => (
                  <button
                    key={dept}
                    type="button"
                    disabled={loadingDept}
                    onClick={() => void handleDeptChange(dept)}
                    className={cn(
                      "px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer disabled:opacity-60",
                      activeDept === dept
                        ? "bg-white text-indigo-950 shadow-xs"
                        : "text-indigo-100 hover:bg-white/10",
                    )}
                  >
                    {DEPT_META[dept].label}
                  </button>
                ))}
              </div>
              <Link href="/library">
                <Button
                  variant="secondary"
                  size="sm"
                  className="bg-indigo-500/25 text-white border border-indigo-400/30 hover:bg-indigo-500/40"
                >
                  <BookOpen className="size-4 mr-1.5" />
                  Browse All 19 Departments
                </Button>
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-3 shrink-0">
            <div className="rounded-xl bg-white/10 backdrop-blur-xs border border-white/10 p-3.5">
              <div className="text-xs text-indigo-200">{activeDept} Courses</div>
              <div className="text-2xl font-bold mt-0.5">
                {loadingDept ? "—" : courses.length}
              </div>
              <div className="text-[11px] text-slate-300">Sem 3 &amp; Sem 4</div>
            </div>
            <div className="rounded-xl bg-white/10 backdrop-blur-xs border border-white/10 p-3.5">
              <div className="text-xs text-indigo-200">Mapped Qs</div>
              <div className="text-2xl font-bold mt-0.5">
                {loadingDept ? "—" : totals.questions.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-300">With sub-questions</div>
            </div>
            <div className="rounded-xl bg-white/10 backdrop-blur-xs border border-white/10 p-3.5">
              <div className="text-xs text-indigo-200">Topics Hit</div>
              <div className="text-2xl font-bold mt-0.5">
                {loadingDept ? (
                  "—"
                ) : (
                  <>
                    {totals.topicsCovered}
                    <span className="text-sm font-normal text-slate-300">/{totals.topicsTotal}</span>
                  </>
                )}
              </div>
              <div className="text-[11px] text-slate-300">Syllabus leaf nodes</div>
            </div>
            <div className="rounded-xl bg-white/10 backdrop-blur-xs border border-white/10 p-3.5">
              <div className="text-xs text-indigo-200">Library Archive</div>
              <div className="text-2xl font-bold mt-0.5">2,640</div>
              <div className="text-[11px] text-slate-300">Files · 19 Depts</div>
            </div>
          </div>
        </div>
      </section>

      {/* Instant Question Search + Semester Filter */}
      <section className="space-y-2.5">
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          <div className="relative flex-1 max-w-xl">
            <Search className="size-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={searchQuery}
              onChange={(e) => {
                const val = e.target.value;
                setSearchQuery(val);
                if (val.trim().length < 2) {
                  setSearchResults(null);
                  setSearching(false);
                }
              }}
              placeholder={`Search any concept across ${activeDept} 2nd Year (e.g., ${DEPT_META[activeDept].chips[0]}, ${DEPT_META[activeDept].chips[1]})...`}
              className="pl-10 pr-9 bg-white border-slate-200 h-10"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search query"
                onClick={() => {
                  setSearchQuery("");
                  setSearchResults(null);
                  setSearching(false);
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="size-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-slate-200 self-start sm:self-auto">
            {(
              [
                ["all", "All Semesters"],
                [3, "Sem 3"],
                [4, "Sem 4"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={String(val)}
                onClick={() => setSemesterFilter(val)}
                className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors ${
                  semesterFilter === val
                    ? "bg-indigo-600 text-white"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-slate-400 font-medium">Try:</span>
          {DEPT_META[activeDept].chips.map((chip) => (
            <button
              key={chip}
              onClick={() => setSearchQuery(chip)}
              className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600 hover:border-indigo-300 hover:text-indigo-700 transition-colors"
            >
              {chip}
            </button>
          ))}
        </div>
      </section>

      {/* Search Results Drawer/Panel */}
      {searchQuery.trim().length >= 2 && (
        <Card className="border-indigo-200 bg-white shadow-sm">
          <CardHeader className="pb-3 flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-sm sm:text-base flex flex-wrap items-center gap-2">
              <Search className="size-4 text-indigo-600" />
              <span>Matching Past Questions for &ldquo;{searchQuery.trim()}&rdquo;</span>
              {!searching && searchResults && (
                <Badge variant="secondary" className="text-[11px] font-normal">
                  {searchResults.length} in {activeDept}
                </Badge>
              )}
            </CardTitle>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSearchQuery("")}
              className="text-xs h-7"
            >
              Clear
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {searching ? (
              <div className="space-y-2">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : searchResults && searchResults.length > 0 ? (
              <div className="divide-y divide-slate-100">
                {searchResults.map((q) => (
                  <div
                    key={q.question_id}
                    className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <Link
                          href={`/courses/${q.course_code}?dept=${q.dept_code ?? activeDept}`}
                          className="font-semibold text-indigo-700 hover:underline"
                        >
                          {q.course_code}
                        </Link>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-600 font-medium">
                          Unit {q.unit_no} · {q.topic_title}
                        </span>
                        {q.marks ? (
                          <Badge variant="secondary" className="text-[11px] py-0">
                            {q.marks}M
                          </Badge>
                        ) : null}
                        <BloomBadge level={q.bloom_level} />
                        {q.is_cross_dept && (
                          <SourceBadge label={q.source_label} isCrossDept />
                        )}
                      </div>
                      <p className="text-sm text-slate-800 leading-snug">{q.full_prompt}</p>
                      <div className="text-[11px] text-slate-500">
                        {q.paper_code} · Q{q.q_path} · {q.exam_session ?? q.exam_year ?? ""}
                      </div>
                    </div>
                    <PdfLinkActions
                      url={q.download_url}
                      openLabel="PDF"
                      compact
                      className="shrink-0"
                    />
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-500 py-2">
                No mapped questions matched &ldquo;{searchQuery.trim()}&rdquo;. Try searching in the
                full{" "}
                <Link href="/library" className="text-indigo-600 underline">
                  Paper Library
                </Link>
                .
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* Course Cards Grid */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 flex items-center gap-2">
              <Layers className="size-5 text-indigo-600" />
              {activeDept} 2nd Year Courses
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {DEPT_META[activeDept].fullName} · Click a course to view high-yield topics &amp; CIE unit filters
            </p>
          </div>
          {!loadingDept && courses.length > 0 && (
            <span className="text-xs text-slate-500 font-medium">
              Showing {filteredCourses.length} of {courses.length} courses
            </span>
          )}
        </div>

        {loadingDept ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <Skeleton className="h-52 w-full rounded-xl" />
            <Skeleton className="h-52 w-full rounded-xl" />
            <Skeleton className="h-52 w-full rounded-xl" />
          </div>
        ) : deptError && courses.length === 0 ? (
          <Card className="bg-white border-rose-200">
            <CardContent className="p-8 text-center space-y-3">
              <p className="text-sm text-rose-700 font-medium">{deptError}</p>
              <Button size="sm" onClick={() => void loadDeptCourses(activeDept)}>
                Retry
              </Button>
            </CardContent>
          </Card>
        ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredCourses.map((course) => {
            const revisedCount = revisedMap[course.course_code] ?? 0;
            const revisedPct =
              course.leaf_topics_covered > 0
                ? Math.min(100, Math.round((revisedCount / course.leaf_topics_covered) * 100))
                : 0;

            return (
              <Link
                key={`${activeDept}-${course.course_code}`}
                href={`/courses/${course.course_code}?dept=${activeDept}`}
                className="group block"
              >
                <Card className="h-full border-slate-200/90 bg-white hover:border-indigo-300 hover:shadow-md hover:-translate-y-0.5 transition-all duration-150 flex flex-col justify-between">
                  <CardHeader className="pb-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Badge
                        variant="secondary"
                        className="font-mono text-xs bg-indigo-50 text-indigo-700 border border-indigo-100"
                      >
                        {course.course_code} · Sem {course.semester}
                      </Badge>
                      <ArrowRight className="size-4 text-slate-400 group-hover:text-indigo-600 group-hover:translate-x-0.5 transition-all" />
                    </div>
                    <CardTitle className="text-base sm:text-lg leading-snug group-hover:text-indigo-700 transition-colors">
                      {course.course_name}
                    </CardTitle>
                    <div className="flex flex-wrap gap-1.5 pt-0.5 min-h-5">
                      {course.source_badges.length > 0 ? (
                        course.source_badges.map((badge) => (
                          <SourceBadge
                            key={badge}
                            label={badge}
                            isCrossDept={badge.startsWith("From ")}
                          />
                        ))
                      ) : (
                        <Badge
                          variant="outline"
                          className="text-[10px] font-medium bg-slate-50 text-slate-600 border-slate-200"
                        >
                          Syllabus Only · New P25 Course
                        </Badge>
                      )}
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-4 pt-0">
                    <div className="grid grid-cols-3 gap-2 text-center bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                      <div>
                        <div className="text-sm sm:text-base font-bold text-slate-900">
                          {course.question_count}
                        </div>
                        <div className="text-[11px] text-slate-500">Questions</div>
                      </div>
                      <div>
                        <div className="text-sm sm:text-base font-bold text-slate-900">
                          {course.papers_used_count}
                        </div>
                        <div className="text-[11px] text-slate-500">Papers</div>
                      </div>
                      <div>
                        <div className="text-sm sm:text-base font-bold text-slate-900">
                          {course.leaf_topics_covered}/{course.leaf_topics_total}
                        </div>
                        <div className="text-[11px] text-slate-500">Topics</div>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span className="flex items-center gap-1">
                          <Target className="size-3" /> Bloom&apos;s Mix (L1–L6)
                        </span>
                        <span>
                          {course.papers_used_count > 0
                            ? `~${Math.round(course.question_count / course.papers_used_count)} qs/paper`
                            : "Analyzed"}
                        </span>
                      </div>
                      <BloomDistributionBar counts={course.bloom_counts} />
                    </div>

                    {revisedCount > 0 ? (
                      <div className="space-y-1 pt-1">
                        <div className="flex items-center justify-between text-[11px] text-emerald-700 font-medium">
                          <span className="flex items-center gap-1">
                            <CheckCircle2 className="size-3" /> Revised Topics
                          </span>
                          <span>
                            {revisedCount}/{course.leaf_topics_covered} ({revisedPct}%)
                          </span>
                        </div>
                        <Progress value={revisedPct} className="h-1.5" />
                      </div>
                    ) : (
                      <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
                        <span className="flex items-center gap-1">
                          <FileText className="size-3.5" />{" "}
                          {course.papers_used_count > 0
                            ? "5 Units · Key Topics Ready"
                            : "5 Units · Syllabus Ready"}
                        </span>
                        <span className="text-indigo-600 font-medium group-hover:underline">
                          Open Studio
                        </span>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
        )}
      </section>
    </div>
  );
}
