"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  BarChart3,
  BookMarked,
  Bookmark,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Eye,
  FileText,
  Filter,
  Flame,
  Info,
  Layers,
  Printer,
  Search,
  Sparkles,
  Target,
  X,
  Zap,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  apiFetch,
  type CourseDetailResponse,
  type MappedQuestion,
  type NodeDrilldownResponse,
  type PaperBreakdownResponse,
} from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  BLOOM_META,
  BloomBadge,
  BloomDistributionBar,
  SourceBadge,
} from "@/components/bloom-badges";
import { PdfLinkActions } from "@/components/pdf-link-actions";
import { cn } from "@/lib/utils";

type UnitPreset = "all" | "cie1" | "cie2" | "cie3" | "custom";
type MarksType = "all" | "short" | "long";

function cleanPromptDisplay(raw: string): string {
  return raw
    .replace(/\s+([.,?;:])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function CourseStudio({
  initialData,
}: {
  initialData: CourseDetailResponse;
}) {
  const [data, setData] = useState<CourseDetailResponse>(initialData);
  const [preset, setPreset] = useState<UnitPreset>("all");
  const [selectedUnits, setSelectedUnits] = useState<number[]>([1, 2, 3, 4, 5]);
  const [loadingUnits, setLoadingUnits] = useState(false);

  const [bloomFilter, setBloomFilter] = useState<string | null>(null);
  const [coFilter, setCoFilter] = useState<string | null>(null);
  const [marksType, setMarksType] = useState<MarksType>("all");
  const [courseSearch, setCourseSearch] = useState("");
  const [showUncovered, setShowUncovered] = useState(
    initialData.papers_used.length === 0,
  );
  const [showAllHighYield, setShowAllHighYield] = useState(false);
  const [activeTab, setActiveTab] = useState<string>(
    initialData.papers_used.length === 0 ? "syllabus-tree" : "high-yield",
  );

  const [revisedIds, setRevisedIds] = useState<Set<string>>(new Set());
  const [bookmarkedQuestions, setBookmarkedQuestions] = useState<Record<string, MappedQuestion>>({});
  const [expandedUnits, setExpandedUnits] = useState<Set<number>>(new Set([1, 2, 3, 4, 5]));
  const [showPapersModal, setShowPapersModal] = useState(false);
  const [showCoList, setShowCoList] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Question Bank / 2-Mark Rapid Prep state
  const [bankQuestions, setBankQuestions] = useState<MappedQuestion[] | null>(null);
  const [bankLoading, setBankLoading] = useState(false);

  // Drilldown modal state
  const [drillNodeId, setDrillNodeId] = useState<string | null>(null);
  const [drillData, setDrillData] = useState<NodeDrilldownResponse | null>(null);
  const [drillLoading, setDrillLoading] = useState(false);
  const [drillError, setDrillError] = useState<string | null>(null);

  // In-browser Paper Reader modal state
  const [readerPaperId, setReaderPaperId] = useState<string | null>(null);
  const [readerData, setReaderData] = useState<PaperBreakdownResponse | null>(null);
  const [readerLoading, setReaderLoading] = useState(false);
  const [readerError, setReaderError] = useState<string | null>(null);

  const courseCode = initialData.course.course_code;
  const deptCode = initialData.course.dept_code ?? "CSE";
  const revisedStorageKey = `acadease:revised:${courseCode}`;
  const bookmarkStorageKey = `acadease:bookmarks:${courseCode}`;

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      try {
        const rawRev = localStorage.getItem(revisedStorageKey);
        if (rawRev) {
          setRevisedIds(new Set(JSON.parse(rawRev) as string[]));
        }
        const rawBm = localStorage.getItem(bookmarkStorageKey);
        if (rawBm) {
          setBookmarkedQuestions(JSON.parse(rawBm) as Record<string, MappedQuestion>);
        }
      } catch {
        // ignore storage errors
      }
    });
    return () => {
      active = false;
    };
  }, [revisedStorageKey, bookmarkStorageKey]);

  const toggleRevised = (nodeId: string) => {
    setRevisedIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      try {
        localStorage.setItem(revisedStorageKey, JSON.stringify(Array.from(next)));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const toggleBookmark = (q: MappedQuestion) => {
    setBookmarkedQuestions((prev) => {
      const next = { ...prev };
      if (next[q.question_id]) {
        delete next[q.question_id];
      } else {
        next[q.question_id] = q;
      }
      try {
        localStorage.setItem(bookmarkStorageKey, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const loadQuestionBank = async (
    units: number[] = selectedUnits,
    mType: MarksType = marksType,
    bl: string | null = bloomFilter,
    co: string | null = coFilter,
  ) => {
    setBankLoading(true);
    setActionError(null);
    try {
      const qs = new URLSearchParams();
      qs.set("units", units.join(","));
      qs.set("marksType", mType);
      if (bl) qs.set("bl", bl);
      if (co) qs.set("co", co);
      const res = await apiFetch<{ questions: MappedQuestion[] }>(
        `/api/topics/courses/${encodeURIComponent(courseCode)}/questions?dept=${encodeURIComponent(deptCode)}&${qs.toString()}`,
      );
      setBankQuestions(res.questions);
    } catch {
      setActionError("Could not load question bank from API. Please retry.");
      setBankQuestions([]);
    } finally {
      setBankLoading(false);
    }
  };

  const applyUnits = async (units: number[], nextPreset: UnitPreset) => {
    const clean =
      units.length > 0 ? Array.from(new Set(units)).sort((a, b) => a - b) : [1, 2, 3, 4, 5];
    setPreset(nextPreset);
    setSelectedUnits(clean);
    setExpandedUnits(new Set(clean));
    setLoadingUnits(true);
    setActionError(null);
    try {
      const res = await apiFetch<CourseDetailResponse>(
        `/api/topics/courses/${encodeURIComponent(courseCode)}?dept=${encodeURIComponent(deptCode)}&units=${clean.join(",")}`,
      );
      setData(res);
      if (activeTab === "quick-prep") {
        void loadQuestionBank(clean, marksType, bloomFilter, coFilter);
      } else {
        setBankQuestions(null);
      }
    } catch {
      setActionError("Could not update unit filter from API. Please check connection and retry.");
    } finally {
      setLoadingUnits(false);
    }
  };

  const toggleSingleUnit = (u: number) => {
    const exists = selectedUnits.includes(u);
    const next = exists ? selectedUnits.filter((x) => x !== u) : [...selectedUnits, u];
    if (next.length === 0) return;
    void applyUnits(next, "custom");
  };

  const openDrilldown = async (
    nodeId: string,
    overrideBl: string | null = bloomFilter,
    overrideCo: string | null = coFilter,
    overrideMarks: MarksType = marksType,
  ) => {
    setDrillNodeId(nodeId);
    setDrillLoading(true);
    setDrillData(null);
    setDrillError(null);
    try {
      const qs = new URLSearchParams();
      if (overrideBl) qs.set("bl", overrideBl);
      if (overrideCo) qs.set("co", overrideCo);
      if (overrideMarks !== "all") qs.set("marksType", overrideMarks);
      const queryStr = qs.toString() ? `?${qs.toString()}` : "";
      const res = await apiFetch<NodeDrilldownResponse>(
        `/api/topics/nodes/${encodeURIComponent(nodeId)}${queryStr}`,
      );
      setDrillData(res);
    } catch {
      setDrillError("Could not load topic questions from API. Please try again.");
    } finally {
      setDrillLoading(false);
    }
  };

  const applyBloomFilter = (nextBl: string | null) => {
    setBloomFilter(nextBl);
    if (drillNodeId) void openDrilldown(drillNodeId, nextBl, coFilter, marksType);
    if (activeTab === "quick-prep") void loadQuestionBank(selectedUnits, marksType, nextBl, coFilter);
  };

  const applyCoFilter = (nextCo: string | null) => {
    setCoFilter(nextCo);
    if (drillNodeId) void openDrilldown(drillNodeId, bloomFilter, nextCo, marksType);
    if (activeTab === "quick-prep") void loadQuestionBank(selectedUnits, marksType, bloomFilter, nextCo);
  };

  const applyMarksType = (nextType: MarksType) => {
    setMarksType(nextType);
    if (drillNodeId) void openDrilldown(drillNodeId, bloomFilter, coFilter, nextType);
    if (activeTab === "quick-prep") void loadQuestionBank(selectedUnits, nextType, bloomFilter, coFilter);
  };

  const handleTabChange = (nextTab: string) => {
    setActiveTab(nextTab);
    if (nextTab === "quick-prep" && bankQuestions === null) {
      void loadQuestionBank(selectedUnits, marksType, bloomFilter, coFilter);
    }
  };

  const openPaperReader = async (paperId: string) => {
    setReaderPaperId(paperId);
    setReaderLoading(true);
    setReaderData(null);
    setReaderError(null);
    try {
      const res = await apiFetch<PaperBreakdownResponse>(
        `/api/topics/papers/${encodeURIComponent(paperId)}?dept=${encodeURIComponent(deptCode)}&courseCode=${encodeURIComponent(courseCode)}`,
      );
      setReaderData(res);
    } catch {
      setReaderError("Could not load paper breakdown from API. Please try again.");
    } finally {
      setReaderLoading(false);
    }
  };

  const coveredLeafIds = useMemo(() => {
    const ids: string[] = [];
    for (const u of data.units) {
      for (const mt of u.main_topics ?? []) {
        for (const st of mt.sub_topics ?? []) {
          for (const lf of st.leaf_topics ?? []) {
            if (lf.question_count > 0) ids.push(lf.node_id);
          }
        }
      }
    }
    return ids;
  }, [data.units]);

  const revisedCountInView = useMemo(
    () => coveredLeafIds.filter((id) => revisedIds.has(id)).length,
    [coveredLeafIds, revisedIds],
  );
  const revisedPct =
    coveredLeafIds.length > 0
      ? Math.round((revisedCountInView / coveredLeafIds.length) * 100)
      : 0;

  const filteredHighYield = useMemo(() => {
    const q = courseSearch.trim().toLowerCase();
    return data.high_yield_topics.filter((lf) => {
      if (bloomFilter && (lf.bloom_counts[bloomFilter] ?? 0) === 0) return false;
      if (coFilter && (lf.co_counts[coFilter] ?? 0) === 0) return false;
      if (q) {
        const hay = `${lf.title} ${lf.main_topic ?? ""} ${lf.sub_topic ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.high_yield_topics, bloomFilter, coFilter, courseSearch]);

  const visibleHighYield = showAllHighYield
    ? filteredHighYield
    : filteredHighYield.slice(0, 20);

  // Automatic Bloom's Insight Callout
  const bloomInsight = useMemo(() => {
    const entries = Object.entries(data.filtered_stats.bloom_counts).filter(([, v]) => v > 0);
    const total = entries.reduce((acc, [, v]) => acc + v, 0);
    if (total === 0) return null;
    entries.sort((a, b) => b[1] - a[1]);
    const [topLv, topCnt] = entries[0];
    const pct = Math.round((topCnt / total) * 100);
    const label = BLOOM_META[topLv]?.label ?? topLv;
    const tip =
      topLv === "L1" || topLv === "L2"
        ? "Focus on definitions, conceptual explanations, and neat diagrams."
        : topLv === "L3"
          ? "Prioritize writing code/algorithms, tracing steps, and solving numericals."
          : "Prepare for design comparisons, edge-case analysis, and multi-step problems.";
    return `${pct}% of tagged questions are ${topLv} (${label}) — ${tip}`;
  }, [data.filtered_stats.bloom_counts]);

  const unitBreakdown = data.unit_breakdown ?? [];
  const totalUnitQuestions = Math.max(
    1,
    unitBreakdown.reduce((acc, u) => acc + u.question_count, 0),
  );
  const maxUnitQuestions = Math.max(1, ...unitBreakdown.map((u) => u.question_count));
  const savedList = Object.values(bookmarkedQuestions);
  const filteredBankQuestions = useMemo(() => {
    if (!bankQuestions) return null;
    const q = courseSearch.trim().toLowerCase();
    if (!q) return bankQuestions;
    return bankQuestions.filter(
      (item) =>
        item.full_prompt.toLowerCase().includes(q) ||
        (item.topic_title ?? "").toLowerCase().includes(q),
    );
  }, [bankQuestions, courseSearch]);

  return (
    <div className="space-y-6">
      {/* Breadcrumb & Header */}
      <div className="space-y-3">
        <Link
          href={deptCode === "AIML" ? "/?dept=AIML" : "/"}
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-slate-600 hover:text-indigo-700"
        >
          <ArrowLeft className="size-4" />
          Back to {deptCode} 2nd Year Courses
        </Link>

        <div className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge className="bg-indigo-600 text-white font-mono">
                  {data.course.course_code}
                </Badge>
                <Badge variant="outline" className="font-mono text-xs">
                  {deptCode}
                </Badge>
                <Badge variant="secondary">Semester {data.course.semester}</Badge>
                {data.course.source_badges.map((b) => (
                  <SourceBadge key={b} label={b} isCrossDept={b.startsWith("From ")} />
                ))}
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                {data.course.course_name}
              </h1>
              <p className="text-xs sm:text-sm text-slate-500">{data.course.strategy_note}</p>
            </div>

            <div className="flex flex-wrap gap-2 shrink-0 no-print">
              <Button variant="outline" size="sm" onClick={() => setShowCoList((v) => !v)}>
                <BookMarked className="size-4 mr-1.5" />
                Course Outcomes ({data.course_outcomes.length})
              </Button>
              <Button variant="outline" size="sm" onClick={() => setShowPapersModal(true)}>
                <FileText className="size-4 mr-1.5" />
                Source Papers ({data.papers_used.length})
              </Button>
              <Button variant="outline" size="sm" onClick={() => window.print()}>
                <Printer className="size-4 mr-1.5" />
                Print Study Sheet
              </Button>
            </div>
          </div>

          {showCoList && (
            <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Syllabus Course Outcomes
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {data.course_outcomes.map((co) => (
                  <div key={co.co_code} className="text-xs text-slate-700 flex gap-2">
                    <Badge variant="outline" className="font-mono shrink-0 h-5">
                      {co.co_code}
                    </Badge>
                    <span>{co.description}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* CIE / Unit Filter Bar + Marks Type Filter */}
          <div className="pt-2 border-t border-slate-100 space-y-3 no-print">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-slate-500 mr-1 flex items-center gap-1">
                  <Filter className="size-3.5" /> Exam Scope:
                </span>
                {(
                  [
                    ["all", "All Units (SEE)", [1, 2, 3, 4, 5]],
                    ["cie1", "CIE-1 (Unit 1)", [1]],
                    ["cie2", "CIE-2 (Units 2–3)", [2, 3]],
                    ["cie3", "CIE-3 (Units 4–5)", [4, 5]],
                  ] as const
                ).map(([key, label, units]) => (
                  <button
                    key={key}
                    onClick={() => applyUnits([...units], key)}
                    className={cn(
                      "px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors",
                      preset === key
                        ? "bg-indigo-600 text-white border-indigo-600"
                        : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 justify-between md:justify-end">
                {/* 2-Mark vs Long Answer Filter */}
                {data.papers_used.length > 0 && (
                  <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                    {(
                      [
                        ["all", "All Marks"],
                        ["short", `2M Short (${data.filtered_stats.short_count ?? 0})`],
                        ["long", `Long (${data.filtered_stats.long_count ?? 0})`],
                      ] as const
                    ).map(([val, lbl]) => (
                      <button
                        key={val}
                        onClick={() => {
                          applyMarksType(val);
                          if (val !== "all" && activeTab !== "quick-prep") {
                            handleTabChange("quick-prep");
                          }
                        }}
                        className={cn(
                          "px-2 py-1 rounded-md text-[11px] font-medium transition-colors",
                          marksType === val
                            ? "bg-white text-indigo-700 shadow-xs"
                            : "text-slate-600 hover:text-slate-900",
                        )}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((u) => {
                    const active = selectedUnits.includes(u);
                    return (
                      <button
                        key={u}
                        onClick={() => toggleSingleUnit(u)}
                        className={cn(
                          "size-7 rounded-md text-xs font-semibold border transition-colors",
                          active
                            ? "bg-indigo-50 text-indigo-700 border-indigo-300"
                            : "bg-white text-slate-400 border-slate-200 hover:text-slate-700",
                        )}
                        title={`Toggle Unit ${u}`}
                      >
                        U{u}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {bloomInsight ? (
              <div className="rounded-lg bg-indigo-50/70 border border-indigo-100 px-3 py-2 text-xs text-indigo-900 flex items-center gap-2">
                <Sparkles className="size-3.5 text-indigo-600 shrink-0" />
                <span>{bloomInsight}</span>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                <Info className="size-3.5 shrink-0 text-indigo-500" />
                Past papers currently in the library are Semester End (SEE). Use CIE-1 (Unit 1),
                CIE-2 (Units 2–3), or CIE-3 (Units 4–5) presets above to isolate internal exam
                syllabus topics.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Analytics Row + Unit Weightage Bar */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="bg-white border-slate-200">
          <CardContent className="p-4 space-y-2">
            <div className="text-xs font-medium text-slate-500">
              Scope Coverage (Units {selectedUnits.join(", ")})
            </div>
            <div className="flex items-baseline gap-2.5 flex-wrap">
              <span className="text-2xl font-bold text-slate-900">
                {data.filtered_stats.question_count}
              </span>
              <span className="text-xs text-slate-500">past questions</span>
              <span className="text-slate-300">·</span>
              <span className="text-sm font-semibold text-indigo-700">
                {data.course.papers_used_count} papers
              </span>
            </div>
            <div className="pt-1 space-y-1">
              <div className="flex justify-between text-[11px] text-slate-500">
                <span>Topic Revision Progress</span>
                <span className="font-medium text-emerald-700">
                  {revisedCountInView}/{coveredLeafIds.length} ({revisedPct}%)
                </span>
              </div>
              <Progress value={revisedPct} className="h-1.5" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white border-slate-200">
          <CardContent className="p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500 flex items-center gap-1">
                <Target className="size-3.5" /> Bloom&apos;s Taxonomy Filter
              </span>
              {bloomFilter && (
                <button
                  onClick={() => applyBloomFilter(null)}
                  className="text-[11px] text-indigo-600 hover:underline"
                >
                  Reset
                </button>
              )}
            </div>
            <BloomDistributionBar counts={data.filtered_stats.bloom_counts} />
            <div className="flex flex-wrap gap-1.5">
              {["L1", "L2", "L3", "L4", "L5", "L6"].map((lv) => {
                const cnt = data.filtered_stats.bloom_counts[lv] ?? 0;
                const active = bloomFilter === lv;
                return (
                  <button
                    key={lv}
                    onClick={() => applyBloomFilter(active ? null : lv)}
                    disabled={cnt === 0}
                    className={cn(
                      "px-2 py-0.5 rounded-md text-[11px] font-mono border transition-all disabled:opacity-40",
                      active
                        ? "ring-2 ring-indigo-500 font-bold " + BLOOM_META[lv].colorClass
                        : BLOOM_META[lv].colorClass,
                    )}
                    title={`${lv} (${BLOOM_META[lv].label})`}
                  >
                    {lv}:{cnt}
                  </button>
                );
              })}
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white border-slate-200">
          <CardContent className="p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500 flex items-center gap-1">
                <BarChart3 className="size-3.5" /> Unit Question Share (%)
              </span>
              <div className="flex items-center gap-2">
                {selectedUnits.length < 5 && (
                  <button
                    onClick={() => applyUnits([1, 2, 3, 4, 5], "all")}
                    className="text-[11px] text-indigo-600 hover:underline font-medium"
                  >
                    All Units
                  </button>
                )}
                {coFilter && (
                  <button
                    onClick={() => applyCoFilter(null)}
                    className="text-[11px] text-indigo-600 hover:underline"
                  >
                    Reset {coFilter}
                  </button>
                )}
              </div>
            </div>

            {unitBreakdown.length > 0 && (
              <div className="grid grid-cols-5 gap-1.5 items-end pt-1">
                {unitBreakdown.map((u) => {
                  const barHeight = Math.max(
                    12,
                    Math.round((u.question_count / maxUnitQuestions) * 100),
                  );
                  const sharePct = Math.round((u.question_count / totalUnitQuestions) * 100);
                  const active = selectedUnits.includes(u.unit_no);
                  return (
                    <button
                      key={u.unit_no}
                      onClick={() =>
                        selectedUnits.length === 1 && selectedUnits[0] === u.unit_no
                          ? applyUnits([1, 2, 3, 4, 5], "all")
                          : applyUnits([u.unit_no], "custom")
                      }
                      className="flex flex-col items-center gap-1 group"
                      title={
                        selectedUnits.length === 1 && selectedUnits[0] === u.unit_no
                          ? `Unit ${u.unit_no} isolated — click to show all units`
                          : `Unit ${u.unit_no}: ${u.question_count} questions (${sharePct}% of course)`
                      }
                    >
                      <span className="text-[10px] font-mono text-slate-500">
                        {sharePct}%
                      </span>
                      <div className="w-full h-10 bg-slate-100 rounded-md flex items-end overflow-hidden p-0.5">
                        <div
                          style={{ height: `${barHeight}%` }}
                          className={cn(
                            "w-full rounded-xs transition-all",
                            active
                              ? "bg-indigo-600 group-hover:bg-indigo-700"
                              : "bg-slate-300 group-hover:bg-slate-400",
                          )}
                        />
                      </div>
                      <span
                        className={cn(
                          "text-[11px] font-semibold",
                          active ? "text-indigo-700" : "text-slate-400",
                        )}
                      >
                        U{u.unit_no}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap gap-1 pt-0.5">
              {Object.entries(data.filtered_stats.co_counts)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([co, cnt]) => {
                  const active = coFilter === co;
                  return (
                    <button
                      key={co}
                      onClick={() => applyCoFilter(active ? null : co)}
                      className={cn(
                        "px-1.5 py-0.5 rounded text-[10px] font-mono border transition-all",
                        active
                          ? "bg-indigo-600 text-white border-indigo-600"
                          : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100",
                      )}
                    >
                      {co}:{cnt}
                    </button>
                  );
                })}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Action Error Banner */}
      {actionError && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs text-rose-800 flex items-center justify-between gap-2 no-print">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="font-semibold hover:underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Active Filters Summary Bar */}
      {(preset !== "all" ||
        bloomFilter ||
        coFilter ||
        marksType !== "all" ||
        courseSearch.trim().length > 0) && (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-xl bg-indigo-50/70 border border-indigo-200/80 px-3.5 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-indigo-900 mr-0.5">Active filters:</span>
            {preset !== "all" && (
              <Badge variant="secondary" className="bg-white border-indigo-200 text-indigo-800">
                Units {selectedUnits.join(", ")}
              </Badge>
            )}
            {marksType !== "all" && (
              <Badge variant="secondary" className="bg-white border-indigo-200 text-indigo-800">
                {marksType === "short" ? "2M Short" : "Long"}
              </Badge>
            )}
            {bloomFilter && (
              <Badge variant="secondary" className="bg-white border-indigo-200 text-indigo-800">
                {bloomFilter}
              </Badge>
            )}
            {coFilter && (
              <Badge variant="secondary" className="bg-white border-indigo-200 text-indigo-800">
                {coFilter}
              </Badge>
            )}
            {courseSearch.trim().length > 0 && (
              <Badge variant="secondary" className="bg-white border-indigo-200 text-indigo-800">
                &ldquo;{courseSearch.trim()}&rdquo;
              </Badge>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setBloomFilter(null);
              setCoFilter(null);
              setMarksType("all");
              setCourseSearch("");
              if (preset !== "all") {
                void applyUnits([1, 2, 3, 4, 5], "all");
              } else if (activeTab === "quick-prep") {
                void loadQuestionBank([1, 2, 3, 4, 5], "all", null, null);
              }
            }}
            className="text-indigo-700 font-semibold hover:underline shrink-0"
          >
            Clear all filters
          </button>
        </div>
      )}

      {/* Main Workspace Tabs */}
      {loadingUnits ? (
        <div className="space-y-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : (
        <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="overflow-x-auto pb-1 lg:pb-0">
              <TabsList className="bg-white border border-slate-200 p-1 inline-flex flex-nowrap h-auto">
                <TabsTrigger value="high-yield" className="gap-1.5 whitespace-nowrap">
                  <Flame className="size-4 text-amber-500" />
                  Key Topics ({filteredHighYield.length})
                </TabsTrigger>
                <TabsTrigger value="syllabus-tree" className="gap-1.5 whitespace-nowrap">
                  <Layers className="size-4 text-indigo-600" />
                  Syllabus Tree ({data.units.length})
                </TabsTrigger>
                <TabsTrigger value="quick-prep" className="gap-1.5 whitespace-nowrap">
                  <Zap className="size-4 text-emerald-600" />
                  2M / Question Bank
                </TabsTrigger>
                <TabsTrigger value="saved" className="gap-1.5 whitespace-nowrap">
                  <Bookmark className="size-4 text-indigo-600" />
                  Saved ({savedList.length})
                </TabsTrigger>
              </TabsList>
            </div>

            <div className="relative w-full lg:w-72">
              <Search className="size-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={courseSearch}
                onChange={(e) => setCourseSearch(e.target.value)}
                placeholder="Filter topics or questions..."
                className="pl-9 pr-8 bg-white h-9 text-sm"
              />
              {courseSearch && (
                <button
                  onClick={() => setCourseSearch("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* High-Yield Leaderboard */}
          <TabsContent value="high-yield" className="space-y-3">
            {marksType !== "all" && (
              <div className="no-print text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5 flex items-center justify-between">
                <span>
                  Topic counts show all marks; clicking <strong>View Qs</strong> filters drilldown to{" "}
                  <strong>{marksType === "short" ? "2M Short" : "Long"}</strong> questions.
                </span>
                <button
                  onClick={() => applyMarksType("all")}
                  className="text-amber-900 font-semibold hover:underline ml-2 shrink-0"
                >
                  Show All Marks
                </button>
              </div>
            )}
            {filteredHighYield.length === 0 ? (
              <Card className="bg-white">
                <CardContent className="p-8 text-center text-sm text-slate-500">
                  {data.papers_used.length === 0
                    ? "No past-year exam papers exist yet for this newly introduced course. Open the Syllabus Tree tab to review all 5 units and Course Outcomes."
                    : "No topics matched the active Bloom's / CO filter in these units."}
                </CardContent>
              </Card>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-2.5">
                  {visibleHighYield.map((topic, idx) => {
                    const isRevised = revisedIds.has(topic.node_id);
                    return (
                      <Card
                        key={topic.node_id}
                        className={cn(
                          "bg-white border-slate-200 hover:border-indigo-300 transition-all",
                          isRevised && "bg-emerald-50/40 border-emerald-200",
                        )}
                      >
                        <CardContent className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0">
                            <button
                              onClick={() => toggleRevised(topic.node_id)}
                              className="mt-0.5 text-slate-400 hover:text-emerald-600 shrink-0"
                              title={isRevised ? "Mark unrevised" : "Mark topic revised"}
                            >
                              {isRevised ? (
                                <CheckCircle2 className="size-5 text-emerald-600" />
                              ) : (
                                <Circle className="size-5" />
                              )}
                            </button>

                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-mono font-bold text-indigo-600">
                                  #{idx + 1}
                                </span>
                                <Badge variant="outline" className="text-[11px] py-0">
                                  Unit {topic.unit_no}
                                </Badge>
                                {topic.main_topic && (
                                  <span className="text-[11px] text-slate-500 truncate">
                                    {topic.main_topic}
                                    {topic.sub_topic ? ` › ${topic.sub_topic}` : ""}
                                  </span>
                                )}
                              </div>

                              <button
                                onClick={() => openDrilldown(topic.node_id)}
                                className={cn(
                                  "text-left font-semibold text-sm sm:text-base text-slate-900 hover:text-indigo-700 hover:underline",
                                  isRevised && "line-through text-slate-500",
                                )}
                              >
                                {topic.title}
                              </button>

                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                {topic.years_asked.some((y) => y >= 2025) && (
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] py-0 px-1.5 bg-emerald-50 text-emerald-700 border-emerald-200 font-medium"
                                  >
                                    Recent (2025–26)
                                  </Badge>
                                )}
                                {topic.years_asked.length > 0 && (
                                  <span className="text-[10px] text-slate-500 font-mono">
                                    Asked: {topic.years_asked.join(", ")}
                                  </span>
                                )}
                                {Object.entries(topic.bloom_counts)
                                  .filter(([, v]) => v > 0)
                                  .map(([lv, v]) => (
                                    <Badge
                                      key={lv}
                                      variant="outline"
                                      className={cn(
                                        "text-[10px] font-mono py-0 px-1.5",
                                        BLOOM_META[lv]?.colorClass,
                                        bloomFilter === lv && "ring-1 ring-indigo-500 font-bold",
                                      )}
                                    >
                                      {lv}×{v}
                                    </Badge>
                                  ))}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pl-8 sm:pl-0">
                            <div className="text-left sm:text-right">
                              {(() => {
                                const paperTotal = Math.max(1, data.course.papers_used_count);
                                const pct = Math.min(
                                  100,
                                  Math.round((topic.distinct_papers_count / paperTotal) * 100),
                                );
                                const avgMarks =
                                  topic.question_count > 0 && topic.total_marks > 0
                                    ? (topic.total_marks / topic.question_count).toFixed(1)
                                    : null;
                                const tier =
                                  pct >= 70
                                    ? {
                                        label: "Must-Know",
                                        cls: "bg-rose-50 text-rose-700 border-rose-200",
                                      }
                                    : pct >= 40
                                      ? {
                                          label: "High Yield",
                                          cls: "bg-amber-50 text-amber-800 border-amber-200",
                                        }
                                      : {
                                          label: "Standard",
                                          cls: "bg-slate-100 text-slate-600 border-slate-200",
                                        };
                                return (
                                  <>
                                    <div className="flex items-center sm:justify-end gap-1.5">
                                      <Badge
                                        variant="outline"
                                        className={cn("text-[10px] py-0 font-semibold", tier.cls)}
                                      >
                                        {tier.label} · {pct}% papers
                                      </Badge>
                                    </div>
                                    <div className="text-[11px] text-slate-500 mt-1">
                                      {topic.distinct_papers_count}/{paperTotal} papers ·{" "}
                                      {topic.question_count} qs
                                      {avgMarks ? ` · avg ${avgMarks}M` : ""}
                                    </div>
                                  </>
                                );
                              })()}
                            </div>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => openDrilldown(topic.node_id)}
                              className="h-8 text-xs"
                            >
                              View Qs
                            </Button>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>

                {filteredHighYield.length > 20 && (
                  <div className="flex justify-center pt-1">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setShowAllHighYield((v) => !v)}
                    >
                      {showAllHighYield
                        ? "Show Top 20 Only"
                        : `Show All ${filteredHighYield.length} Covered Topics`}
                    </Button>
                  </div>
                )}
              </>
            )}
          </TabsContent>

          {/* Hierarchical Syllabus Tree */}
          <TabsContent value="syllabus-tree" className="space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-500 px-1">
              <span>
                {data.papers_used.length === 0
                  ? "Browse all 5 units of the official P25 syllabus below."
                  : "Click any unit, sub-topic, or topic badge to view past questions."}
              </span>
              {data.papers_used.length > 0 && (
                <button
                  onClick={() => setShowUncovered((v) => !v)}
                  className="text-indigo-600 font-medium hover:underline"
                >
                  {showUncovered ? "Hide 0-question topics" : "Show uncovered topics too"}
                </button>
              )}
            </div>
            {(() => {
              const qFilter = courseSearch.trim().toLowerCase();
              const filteredUnits = data.units
                .map((unit) => {
                  const mainTopics = (unit.main_topics ?? [])
                    .map((mt) => {
                      const subTopics = (mt.sub_topics ?? [])
                        .map((st) => {
                          const visibleLeaves = (st.leaf_topics ?? []).filter((lf) => {
                            if (!showUncovered && lf.question_count === 0) return false;
                            if (bloomFilter && (lf.bloom_counts[bloomFilter] ?? 0) === 0) return false;
                            if (coFilter && (lf.co_counts[coFilter] ?? 0) === 0) return false;
                            if (qFilter) {
                              const hay = `${lf.title} ${st.title} ${mt.title}`.toLowerCase();
                              if (!hay.includes(qFilter)) return false;
                            }
                            return true;
                          });
                          return { ...st, visibleLeaves };
                        })
                        .filter((st) => st.visibleLeaves.length > 0);
                      return { ...mt, visibleSubTopics: subTopics };
                    })
                    .filter((mt) => mt.visibleSubTopics.length > 0);
                  return { ...unit, visibleMainTopics: mainTopics };
                })
                .filter((unit) => unit.visibleMainTopics.length > 0);

              if (filteredUnits.length === 0) {
                return (
                  <Card className="bg-white">
                    <CardContent className="p-8 text-center text-sm text-slate-500">
                      No syllabus topics match your active search or filter criteria in these units.
                    </CardContent>
                  </Card>
                );
              }

              return filteredUnits.map((unit) => {
                const isOpen = expandedUnits.has(unit.unit_no);
                return (
                  <Card key={unit.node_id} className="bg-white border-slate-200 overflow-hidden">
                    <button
                      onClick={() =>
                        setExpandedUnits((prev) => {
                          const next = new Set(prev);
                          if (next.has(unit.unit_no)) next.delete(unit.unit_no);
                          else next.add(unit.unit_no);
                          return next;
                        })
                      }
                      className="w-full px-4 py-3.5 flex items-center justify-between gap-3 bg-slate-50/80 hover:bg-slate-100/80 text-left border-b border-slate-100"
                    >
                      <div className="flex items-center gap-2.5">
                        {isOpen ? (
                          <ChevronDown className="size-4 text-slate-500" />
                        ) : (
                          <ChevronRight className="size-4 text-slate-500" />
                        )}
                        <span className="font-bold text-sm sm:text-base text-slate-900">
                          {unit.title}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-xs text-slate-600">
                        <Badge variant="secondary">{unit.question_count} qs</Badge>
                      </div>
                    </button>

                    {isOpen && (
                      <CardContent className="p-4 space-y-4">
                        {unit.visibleMainTopics.map((mt) => (
                          <div key={mt.node_id} className="space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <button
                                onClick={() => mt.question_count > 0 && openDrilldown(mt.node_id)}
                                className={cn(
                                  "font-semibold text-sm text-indigo-800 text-left",
                                  mt.question_count > 0 ? "hover:underline" : "cursor-default",
                                )}
                              >
                                {mt.title}
                              </button>
                              {mt.question_count > 0 && (
                                <button
                                  onClick={() => openDrilldown(mt.node_id)}
                                  className="text-xs text-indigo-600 hover:underline shrink-0"
                                >
                                  View {mt.question_count} qs
                                </button>
                              )}
                            </div>

                            <div className="pl-3 border-l-2 border-slate-200 space-y-3">
                              {mt.visibleSubTopics.map((st) => (
                                <div key={st.node_id} className="space-y-1.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <button
                                      onClick={() =>
                                        st.question_count > 0 && openDrilldown(st.node_id)
                                      }
                                      className={cn(
                                        "text-xs font-semibold text-slate-700 text-left",
                                        st.question_count > 0
                                          ? "hover:text-indigo-700"
                                          : "cursor-default",
                                      )}
                                    >
                                      {st.title}
                                    </button>
                                    <span className="text-[11px] text-slate-400">
                                      {st.question_count} qs
                                    </span>
                                  </div>

                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                    {st.visibleLeaves.map((lf) => {
                                      const revised = revisedIds.has(lf.node_id);
                                      const hasQs = lf.question_count > 0;
                                      return (
                                        <div
                                          key={lf.node_id}
                                          className={cn(
                                            "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs",
                                            hasQs
                                              ? "bg-white border-slate-200 hover:border-indigo-300"
                                              : "bg-slate-50/70 border-slate-100 text-slate-600",
                                            revised && "bg-emerald-50/60 border-emerald-200",
                                          )}
                                        >
                                          <div className="flex items-center gap-2 min-w-0">
                                            {hasQs && (
                                              <button
                                                onClick={() => toggleRevised(lf.node_id)}
                                                className="shrink-0 text-slate-400 hover:text-emerald-600"
                                                title="Mark topic revised"
                                              >
                                                {revised ? (
                                                  <CheckCircle2 className="size-3.5 text-emerald-600" />
                                                ) : (
                                                  <Circle className="size-3.5" />
                                                )}
                                              </button>
                                            )}
                                            <button
                                              disabled={!hasQs}
                                              onClick={() => hasQs && openDrilldown(lf.node_id)}
                                              className={cn(
                                                "truncate text-left",
                                                hasQs
                                                  ? "text-slate-800 hover:text-indigo-700 font-medium"
                                                  : "cursor-default",
                                                revised && "line-through text-slate-500",
                                              )}
                                              title={lf.title}
                                            >
                                              {lf.title}
                                            </button>
                                          </div>

                                          {hasQs ? (
                                            <button
                                              onClick={() => openDrilldown(lf.node_id)}
                                              className="shrink-0 font-mono text-[11px] px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold"
                                            >
                                              {lf.question_count}
                                            </button>
                                          ) : (
                                            <span className="shrink-0 text-[10px] text-slate-300">
                                              0
                                            </span>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </CardContent>
                    )}
                  </Card>
                );
              });
            })()}
          </TabsContent>

          {/* 2-Mark Quick Prep & Full Question Bank Tab */}
          <TabsContent value="quick-prep" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-xs">
              <span className="text-slate-600">
                Showing{" "}
                <strong>
                  {marksType === "short"
                    ? "2-Mark / Short Questions (≤4M)"
                    : marksType === "long"
                      ? "Long Questions (>4M)"
                      : "All Questions"}
                </strong>{" "}
                for Units {selectedUnits.join(", ")}
                {bloomFilter ? ` · ${bloomFilter}` : ""}
                {coFilter ? ` · ${coFilter}` : ""}
              </span>
              <span className="font-mono font-semibold text-indigo-700">
                {filteredBankQuestions?.length ?? 0} questions
              </span>
            </div>

            {bankLoading ? (
              <div className="space-y-2.5">
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-24 w-full" />
              </div>
            ) : filteredBankQuestions && filteredBankQuestions.length > 0 ? (
              <div className="space-y-2.5">
                {filteredBankQuestions.map((q) => {
                  const isSaved = Boolean(bookmarkedQuestions[q.question_id]);
                  return (
                    <Card key={q.question_id} className="bg-white border-slate-200">
                      <CardContent className="p-3.5 sm:p-4 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant="outline" className="text-[11px]">
                              Unit {q.unit_no}
                            </Badge>
                            {q.topic_title && (
                              <span className="text-xs font-medium text-indigo-700">
                                {q.topic_title}
                              </span>
                            )}
                            <Badge variant="secondary" className="font-mono text-[11px]">
                              Q{q.q_path}
                            </Badge>
                            {q.marks ? (
                              <Badge variant="outline" className="text-[11px]">
                                {q.marks}M
                              </Badge>
                            ) : null}
                            <BloomBadge level={q.bloom_level} />
                            {q.is_cross_dept && (
                              <SourceBadge label={q.source_label} isCrossDept />
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            <Button
                              size="sm"
                              variant={isSaved ? "secondary" : "ghost"}
                              onClick={() => toggleBookmark(q)}
                              className="h-7 px-2 text-xs"
                              title={isSaved ? "Remove bookmark" : "Save for revision"}
                            >
                              <Bookmark
                                className={cn(
                                  "size-3.5",
                                  isSaved ? "fill-indigo-600 text-indigo-600" : "text-slate-400",
                                )}
                              />
                            </Button>
                            <PdfLinkActions url={q.download_url} openLabel="PDF" compact />
                          </div>
                        </div>

                        {q.parent_prompt && (
                          <p className="text-xs text-slate-500 italic">
                            {cleanPromptDisplay(q.parent_prompt)}
                          </p>
                        )}
                        <p className="text-sm text-slate-900 leading-relaxed">
                          {cleanPromptDisplay(q.text)}
                        </p>
                        <div className="text-[11px] text-slate-500">
                          {q.paper_code} · {q.exam_session ?? q.exam_year ?? ""}
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            ) : (
              <Card className="bg-white">
                <CardContent className="p-8 text-center text-sm text-slate-500">
                  No questions matched this filter combination.
                </CardContent>
              </Card>
            )}
          </TabsContent>

          {/* Saved / Bookmarked Questions Tab */}
          <TabsContent value="saved" className="space-y-3">
            {savedList.length === 0 ? (
              <Card className="bg-white">
                <CardContent className="p-8 text-center space-y-2">
                  <Bookmark className="size-7 text-slate-300 mx-auto" />
                  <p className="text-sm text-slate-600 font-medium">No saved questions yet</p>
                  <p className="text-xs text-slate-400">
                    Click the bookmark icon on any past question to flag it here for final revision.
                  </p>
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-2.5">
                {savedList.map((q) => (
                  <Card key={q.question_id} className="bg-white border-indigo-200/80">
                    <CardContent className="p-3.5 sm:p-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline" className="text-[11px]">
                            Unit {q.unit_no}
                          </Badge>
                          <Badge variant="secondary" className="font-mono text-[11px]">
                            Q{q.q_path}
                          </Badge>
                          {q.marks ? (
                            <Badge variant="outline" className="text-[11px]">
                              {q.marks}M
                            </Badge>
                          ) : null}
                          <BloomBadge level={q.bloom_level} showLabel />
                          <SourceBadge label={q.source_label} isCrossDept={q.is_cross_dept} />
                        </div>

                        <div className="flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => toggleBookmark(q)}
                            className="h-7 px-2 text-xs text-indigo-600"
                            title="Remove bookmark"
                          >
                            <Bookmark className="size-3.5 fill-indigo-600" />
                          </Button>
                          <PdfLinkActions url={q.download_url} openLabel="PDF" compact />
                        </div>
                      </div>

                      {q.parent_prompt && (
                        <p className="text-xs text-slate-500 italic">
                          {cleanPromptDisplay(q.parent_prompt)}
                        </p>
                      )}
                      <p className="text-sm text-slate-900 leading-relaxed">
                        {cleanPromptDisplay(q.text)}
                      </p>
                      <div className="text-[11px] text-slate-500">
                        {q.paper_code} · {q.paper_title} · {q.exam_session ?? q.exam_year ?? ""}
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </TabsContent>
        </Tabs>
      )}

      {/* Topic Question Drilldown Modal */}
      <Dialog open={Boolean(drillNodeId)} onOpenChange={(open) => !open && setDrillNodeId(null)}>
        <DialogContent className="sm:max-w-3xl max-w-3xl w-[95vw] max-h-[88vh] flex flex-col p-0 gap-0">
          <DialogHeader className="px-5 py-4 border-b border-slate-100 shrink-0">
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 mb-1">
              {(drillData?.breadcrumbs ?? []).map((b, i) => (
                <span key={b.node_id} className="flex items-center gap-1">
                  {i > 0 && <span>›</span>}
                  <span>{b.title}</span>
                </span>
              ))}
            </div>
            <DialogTitle className="text-base sm:text-lg pr-6">
              {drillData?.node.title ?? "Loading topic questions..."}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {drillData
                ? `${drillData.total} past question${drillData.total === 1 ? "" : "s"} mapped${
                    bloomFilter ? ` · Filtered ${bloomFilter}` : ""
                  }${coFilter ? ` · Filtered ${coFilter}` : ""}${
                    marksType !== "all" ? ` · ${marksType === "short" ? "2M Short" : "Long"}` : ""
                  }`
                : "Fetching mapped questions from Cloudflare D1..."}
            </DialogDescription>
          </DialogHeader>

          <ScrollArea className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            {drillLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-24 w-full" />
              </div>
            ) : drillError ? (
              <p className="text-sm text-rose-600 py-6 text-center">{drillError}</p>
            ) : drillData && drillData.questions.length > 0 ? (
              <div className="space-y-3">
                {drillData.questions.map((q) => {
                  const isSaved = Boolean(bookmarkedQuestions[q.question_id]);
                  return (
                    <div
                      key={q.question_id}
                      className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="secondary" className="font-mono text-[11px]">
                            Q{q.q_path}
                          </Badge>
                          {q.marks ? (
                            <Badge variant="outline" className="text-[11px] bg-white">
                              {q.marks} Marks
                            </Badge>
                          ) : null}
                          <BloomBadge level={q.bloom_level} showLabel />
                          {q.cos.map((c) => (
                            <Badge
                              key={c}
                              variant="outline"
                              className="font-mono text-[11px] bg-white"
                            >
                              {c}
                            </Badge>
                          ))}
                          <SourceBadge label={q.source_label} isCrossDept={q.is_cross_dept} />
                        </div>

                        <div className="flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => toggleBookmark(q)}
                            className="h-7 w-7 p-0"
                            title={isSaved ? "Remove bookmark" : "Bookmark question"}
                          >
                            <Bookmark
                              className={cn(
                                "size-3.5",
                                isSaved ? "fill-indigo-600 text-indigo-600" : "text-slate-400",
                              )}
                            />
                          </Button>
                          <PdfLinkActions url={q.download_url} openLabel="Open PDF" compact />
                        </div>
                      </div>

                      {q.parent_prompt && (
                        <p className="text-xs text-slate-500 italic">
                          {cleanPromptDisplay(q.parent_prompt)}
                        </p>
                      )}
                      <p className="text-sm text-slate-900 leading-relaxed">
                        {cleanPromptDisplay(q.text)}
                      </p>

                      <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-2">
                        <span className="font-mono">{q.paper_code}</span>
                        <span>·</span>
                        <span>{q.paper_title}</span>
                        {(q.exam_session || q.exam_year) && (
                          <>
                            <span>·</span>
                            <span>{q.exam_session ?? q.exam_year}</span>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-slate-500 py-6 text-center">
                No questions matched the active filter for this topic.
              </p>
            )}
          </ScrollArea>
        </DialogContent>
      </Dialog>

      {/* Source Papers Modal */}
      <Dialog open={showPapersModal} onOpenChange={setShowPapersModal}>
        <DialogContent className="sm:max-w-2xl max-w-2xl w-[95vw] max-h-[85vh] flex flex-col p-0 gap-0">
          <DialogHeader className="px-5 py-4 border-b border-slate-100 shrink-0">
            <DialogTitle>Source Papers Used ({data.papers_used.length})</DialogTitle>
            <DialogDescription className="text-xs">
              Deduplicated Semester End papers analyzed for {data.course.course_name}. Cross-branch
              fallbacks are explicitly badged.
            </DialogDescription>
          </DialogHeader>
          <ScrollArea className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            <div className="space-y-2.5">
              {data.papers_used.map((p) => (
                <div
                  key={p.paper_id}
                  className="rounded-xl border border-slate-200 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="secondary" className="font-mono text-xs">
                        {p.paper_code ?? "Paper"}
                      </Badge>
                      <SourceBadge label={p.source_label} isCrossDept={p.is_cross_dept} />
                      {p.is_partial_paper && (
                        <Badge variant="outline" className="text-[10px]">
                          Partial Overlap
                        </Badge>
                      )}
                    </div>
                    <div className="text-sm font-medium text-slate-900 truncate">
                      {p.paper_title}
                    </div>
                    <div className="text-xs text-slate-500">
                      {p.exam_session ?? p.exam_year ?? ""} · {p.mapped_questions} mapped questions
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      size="sm"
                      variant="secondary"
                      className="h-7 text-xs"
                      onClick={() => void openPaperReader(p.paper_id)}
                    >
                      <Eye className="size-3.5 mr-1" />
                      Inspect Paper
                    </Button>
                    <PdfLinkActions url={p.download_url} openLabel="PDF" compact />
                  </div>
                </div>
              ))}
            </div>
          </ScrollArea>
        </DialogContent>
      </Dialog>

      {/* In-Browser Paper Reader Modal */}
      <Dialog open={Boolean(readerPaperId)} onOpenChange={(open) => !open && setReaderPaperId(null)}>
        <DialogContent className="sm:max-w-3xl max-w-3xl w-[95vw] max-h-[88vh] flex flex-col p-0 gap-0">
          <DialogHeader className="px-5 py-4 border-b border-slate-100 shrink-0">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              {readerData?.paper.paper_code && (
                <Badge variant="secondary" className="font-mono text-xs">
                  {readerData.paper.paper_code}
                </Badge>
              )}
              {readerData?.paper && (
                <SourceBadge
                  label={readerData.paper.source_label}
                  isCrossDept={readerData.paper.is_cross_dept}
                />
              )}
              {readerData?.paper.exam_session && (
                <span className="text-xs text-slate-500">{readerData.paper.exam_session}</span>
              )}
            </div>
            <DialogTitle className="text-base sm:text-lg pr-6">
              {readerData?.paper.paper_title ?? "Loading Question Paper..."}
            </DialogTitle>
            <DialogDescription className="text-xs flex flex-wrap items-center justify-between gap-2 pt-1">
              <span>
                {readerData
                  ? `${readerData.total} extracted questions mapped to ${courseCode} syllabus`
                  : "Loading full paper breakdown from Cloudflare D1..."}
              </span>
              {readerData?.paper.download_url && (
                <PdfLinkActions url={readerData.paper.download_url} openLabel="Original PDF" compact />
              )}
            </DialogDescription>
          </DialogHeader>

          <ScrollArea className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            {readerLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-24 w-full" />
              </div>
            ) : readerError ? (
              <p className="text-sm text-rose-600 py-6 text-center">{readerError}</p>
            ) : readerData && readerData.questions.length > 0 ? (
              <div className="space-y-3">
                {readerData.questions.map((q) => {
                  const isSaved = Boolean(bookmarkedQuestions[q.question_id]);
                  return (
                    <div
                      key={q.question_id}
                      className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline" className="text-[11px] bg-white">
                            {q.part === "PART-A"
                              ? "Part A"
                              : `Unit ${q.paper_unit ?? q.unit_no}`}
                          </Badge>
                          <Badge variant="secondary" className="font-mono text-[11px]">
                            Q{q.q_path}
                          </Badge>
                          {q.marks ? (
                            <Badge variant="outline" className="text-[11px] bg-white">
                              {q.marks}M
                            </Badge>
                          ) : null}
                          <BloomBadge level={q.bloom_level} />
                          {q.cos.map((c) => (
                            <Badge
                              key={c}
                              variant="outline"
                              className="font-mono text-[10px] bg-white"
                            >
                              {c}
                            </Badge>
                          ))}
                          {q.topic_title && (
                            <span className="text-[11px] font-medium text-indigo-700">
                              → Unit {q.unit_no}: {q.topic_title}
                            </span>
                          )}
                        </div>

                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => toggleBookmark(q)}
                          className="h-7 w-7 p-0"
                          title={isSaved ? "Remove bookmark" : "Bookmark question"}
                        >
                          <Bookmark
                            className={cn(
                              "size-3.5",
                              isSaved ? "fill-indigo-600 text-indigo-600" : "text-slate-400",
                            )}
                          />
                        </Button>
                      </div>

                      {q.parent_prompt && (
                        <p className="text-xs text-slate-500 italic">
                          {cleanPromptDisplay(q.parent_prompt)}
                        </p>
                      )}
                      <p className="text-sm text-slate-900 leading-relaxed">
                        {cleanPromptDisplay(q.text)}
                      </p>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-slate-500 py-6 text-center">
                No extracted questions found for this paper.
              </p>
            )}
          </ScrollArea>
        </DialogContent>
      </Dialog>
    </div>
  );
}
