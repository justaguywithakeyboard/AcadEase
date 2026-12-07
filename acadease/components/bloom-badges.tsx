import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export const BLOOM_META: Record<
  string,
  { label: string; colorClass: string; barClass: string }
> = {
  L1: {
    label: "Remember",
    colorClass: "bg-sky-50 text-sky-700 border-sky-200",
    barClass: "bg-sky-500",
  },
  L2: {
    label: "Understand",
    colorClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
    barClass: "bg-indigo-500",
  },
  L3: {
    label: "Apply",
    colorClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    barClass: "bg-emerald-500",
  },
  L4: {
    label: "Analyze",
    colorClass: "bg-amber-50 text-amber-800 border-amber-200",
    barClass: "bg-amber-500",
  },
  L5: {
    label: "Evaluate",
    colorClass: "bg-orange-50 text-orange-800 border-orange-200",
    barClass: "bg-orange-500",
  },
  L6: {
    label: "Create",
    colorClass: "bg-rose-50 text-rose-700 border-rose-200",
    barClass: "bg-rose-500",
  },
};

export function BloomBadge({
  level,
  showLabel = false,
  className,
}: {
  level: string | null | undefined;
  showLabel?: boolean;
  className?: string;
}) {
  if (!level) return null;
  const meta = BLOOM_META[level.toUpperCase()] ?? {
    label: level,
    colorClass: "bg-slate-100 text-slate-700 border-slate-200",
    barClass: "bg-slate-400",
  };
  return (
    <Badge
      variant="outline"
      className={cn("font-mono text-[11px] font-semibold px-1.5 py-0", meta.colorClass, className)}
    >
      {level.toUpperCase()}
      {showLabel ? ` · ${meta.label}` : ""}
    </Badge>
  );
}

export function SourceBadge({
  label,
  isCrossDept,
}: {
  label: string;
  isCrossDept: boolean;
}) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "text-[11px] font-medium",
        isCrossDept
          ? "bg-amber-50 text-amber-800 border-amber-200"
          : "bg-slate-100 text-slate-700 border-slate-200",
      )}
    >
      {label}
    </Badge>
  );
}

export function BloomDistributionBar({
  counts,
}: {
  counts: Record<string, number>;
}) {
  const levels = ["L1", "L2", "L3", "L4", "L5", "L6"];
  const total = levels.reduce((acc, k) => acc + (counts[k] ?? 0), 0);
  if (total === 0) {
    return <div className="h-2 w-full rounded-full bg-slate-100" />;
  }
  return (
    <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden flex">
      {levels.map((lv) => {
        const val = counts[lv] ?? 0;
        if (val <= 0) return null;
        const pct = (val / total) * 100;
        return (
          <div
            key={lv}
            style={{ width: `${pct}%` }}
            className={cn("h-full", BLOOM_META[lv]?.barClass ?? "bg-slate-400")}
            title={`${lv} (${BLOOM_META[lv]?.label}): ${val} questions`}
          />
        );
      })}
    </div>
  );
}
