"use client";

import Link from "next/link";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="py-12 flex items-center justify-center">
      <Card className="max-w-md w-full bg-white border-slate-200">
        <CardContent className="p-6 text-center space-y-4">
          <div className="size-12 mx-auto rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
            <AlertTriangle className="size-6" />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-slate-900">
              Could not reach AcadEase API
            </h2>
            <p className="text-xs text-slate-500 break-words">
              {error.message || "Temporary network error while fetching from Cloudflare D1."}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2">
            <Button onClick={reset} size="sm">
              <RotateCcw className="size-3.5 mr-1.5" />
              Try Again
            </Button>
            <Link href="/">
              <Button variant="outline" size="sm">
                Home
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
