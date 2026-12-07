"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { BookOpen, GraduationCap, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

export function Navbar() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isLibrary = pathname.startsWith("/library");
  const deptParam = searchParams.get("dept")?.toUpperCase();
  const isAimlCourse = pathname.startsWith("/courses/P25CI") || pathname.startsWith("/courses/P25MACS");
  const activeDept = deptParam === "AIML" || isAimlCourse ? "AIML" : "CSE";

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-3">
        <Link href="/" className="flex items-center gap-2.5 shrink-0">
          <div className="size-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
            <GraduationCap className="size-5" />
          </div>
          <div className="leading-tight">
            <div className="font-bold text-base sm:text-lg tracking-tight text-slate-900">
              AcadEase
            </div>
            <div className="hidden sm:block text-[11px] text-slate-500 font-medium">
              Exam Prep &amp; PYQ Intelligence
            </div>
          </div>
        </Link>

        <nav className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200/70">
          <Link
            href={activeDept === "AIML" ? "/?dept=AIML" : "/"}
            className={cn(
              "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-all",
              !isLibrary
                ? "bg-white text-indigo-700 shadow-xs"
                : "text-slate-600 hover:text-slate-900",
            )}
          >
            <Sparkles className="size-3.5 sm:size-4" />
            <span>Key Topics</span>
          </Link>
          <Link
            href="/library"
            className={cn(
              "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-all",
              isLibrary
                ? "bg-white text-indigo-700 shadow-xs"
                : "text-slate-600 hover:text-slate-900",
            )}
          >
            <BookOpen className="size-3.5 sm:size-4" />
            <span>Paper Library</span>
          </Link>
        </nav>

        <div className="hidden md:flex items-center gap-2 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/70 font-medium">
            <span className="size-1.5 rounded-full bg-emerald-500" />
            CSE &amp; AIML · 2nd Year
          </span>
        </div>
      </div>
    </header>
  );
}
