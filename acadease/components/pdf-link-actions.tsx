"use client";

import { useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function PdfLinkActions({
  url,
  openLabel = "Open PDF",
  compact = false,
  className,
}: {
  url: string;
  openLabel?: string;
  compact?: boolean;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div className={cn("inline-flex items-center gap-1.5", className)}>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        title="Opens campus LAN PDF link (http://192.168.10.87:4000)"
      >
        <Button
          type="button"
          size="sm"
          variant="outline"
          className={cn("bg-white text-xs", compact ? "h-7 px-2.5" : "h-8 px-3")}
        >
          <ExternalLink className="size-3 mr-1" />
          {openLabel}
        </Button>
      </a>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        onClick={handleCopy}
        title="Copy campus LAN PDF link (useful if HTTPS blocks direct HTTP download)"
        aria-label={copied ? "Copied PDF link" : "Copy campus LAN PDF link"}
        className={cn(
          "text-slate-500 hover:text-slate-900",
          compact ? "h-7 w-7 p-0" : "h-8 w-8 p-0",
        )}
      >
        {copied ? (
          <Check className="size-3.5 text-emerald-600" />
        ) : (
          <Copy className="size-3.5" />
        )}
      </Button>
    </div>
  );
}
