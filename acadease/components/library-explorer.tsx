"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Building2,
  Calendar,
  ChevronRight,
  FileText,
  FolderOpen,
  Search,
  X,
} from "lucide-react";
import {
  apiFetch,
  formatBytes,
  type LibraryBitstream,
  type LibraryCollection,
  type LibraryCommunity,
  type LibraryItem,
} from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { PdfLinkActions } from "@/components/pdf-link-actions";

export function LibraryExplorer({
  initialCommunities,
}: {
  initialCommunities: LibraryCommunity[];
}) {
  const [communities] = useState<LibraryCommunity[]>(initialCommunities);

  // Scoped Search state
  const [query, setQuery] = useState("");
  const [scopeCommunityId, setScopeCommunityId] = useState<string>("all");
  const [scopeCollectionId, setScopeCollectionId] = useState<string>("all");
  const [scopeYear, setScopeYear] = useState<string>("all");
  const [scopeCollections, setScopeCollections] = useState<LibraryCollection[]>([]);

  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<LibraryItem[] | null>(null);

  // Hierarchical Browse state
  const [browseCommunity, setBrowseCommunity] = useState<LibraryCommunity | null>(null);
  const [browseCollections, setBrowseCollections] = useState<LibraryCollection[]>([]);
  const [browseCollection, setBrowseCollection] = useState<LibraryCollection | null>(null);
  const [browseItems, setBrowseItems] = useState<LibraryItem[]>([]);
  const [folderFilter, setFolderFilter] = useState("");
  const [browseItem, setBrowseItem] = useState<LibraryItem | null>(null);
  const [browseFiles, setBrowseFiles] = useState<LibraryBitstream[]>([]);
  const [browseLoading, setBrowseLoading] = useState(false);
  const [browseError, setBrowseError] = useState<string | null>(null);

  const handleScopeCommunityChange = (val: string | null) => {
    const next = val ?? "all";
    setScopeCommunityId(next);
    setScopeCollectionId("all");
    if (next === "all") {
      setScopeCollections([]);
      if (query.trim().length === 0 && scopeYear === "all") {
        setSearchResults(null);
        setSearching(false);
      }
      return;
    }
    apiFetch<{ collections: LibraryCollection[] }>(
      `/api/library/browse?communityId=${next}`,
    )
      .then((res) => setScopeCollections(res.collections))
      .catch(() => setScopeCollections([]));
  };

  // Trigger scoped results whenever text OR any scope dropdown is active
  const hasSearchOrFilter =
    query.trim().length > 0 ||
    scopeCommunityId !== "all" ||
    scopeCollectionId !== "all" ||
    scopeYear !== "all";

  useEffect(() => {
    if (!hasSearchOrFilter) {
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set("q", query.trim());
        if (scopeCommunityId !== "all") params.set("communityId", scopeCommunityId);
        if (scopeCollectionId !== "all") params.set("collectionId", scopeCollectionId);
        if (scopeYear !== "all") params.set("year", scopeYear);
        params.set("limit", "60");
        const res = await apiFetch<{ results: LibraryItem[] }>(
          `/api/library/search?${params.toString()}`,
        );
        setSearchResults(res.results);
      } catch {
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    }, 240);
    return () => clearTimeout(timer);
  }, [query, scopeCommunityId, scopeCollectionId, scopeYear, hasSearchOrFilter]);

  const openCommunity = async (comm: LibraryCommunity) => {
    setBrowseCommunity(comm);
    setBrowseCollection(null);
    setBrowseItem(null);
    setBrowseFiles([]);
    setFolderFilter("");
    setBrowseError(null);
    setBrowseLoading(true);
    try {
      const res = await apiFetch<{
        collections: LibraryCollection[];
        items: LibraryItem[];
      }>(`/api/library/browse?communityId=${comm.id}`);
      setBrowseCollections(res.collections);
      setBrowseItems(res.items);
    } catch {
      setBrowseError(`Could not load ${comm.name}. Please try again.`);
    } finally {
      setBrowseLoading(false);
    }
  };

  const openCollection = async (col: LibraryCollection) => {
    if (!browseCommunity) return;
    setBrowseCollection(col);
    setBrowseItem(null);
    setBrowseFiles([]);
    setFolderFilter("");
    setBrowseError(null);
    setBrowseLoading(true);
    try {
      const res = await apiFetch<{ items: LibraryItem[] }>(
        `/api/library/browse?communityId=${browseCommunity.id}&collectionId=${col.id}`,
      );
      setBrowseItems(res.items);
    } catch {
      setBrowseError(`Could not load ${col.name}. Please try again.`);
    } finally {
      setBrowseLoading(false);
    }
  };

  const openItem = async (it: LibraryItem) => {
    setBrowseItem(it);
    setBrowseError(null);
    setBrowseLoading(true);
    try {
      const res = await apiFetch<{ bitstreams: LibraryBitstream[] }>(
        `/api/library/browse?itemId=${it.id}`,
      );
      setBrowseFiles(res.bitstreams);
    } catch {
      setBrowseError(`Could not load files for ${it.title}. Please try again.`);
    } finally {
      setBrowseLoading(false);
    }
  };

  const resetToAllDepartments = () => {
    setBrowseCommunity(null);
    setBrowseCollections([]);
    setBrowseCollection(null);
    setBrowseItems([]);
    setFolderFilter("");
    setBrowseItem(null);
    setBrowseFiles([]);
    setBrowseError(null);
  };

  const filteredBrowseItems = useMemo(() => {
    const q = folderFilter.trim().toLowerCase();
    if (!q) return browseItems;
    return browseItems.filter((it) => it.title.toLowerCase().includes(q));
  }, [browseItems, folderFilter]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Question Paper Library
          </h1>
          <p className="text-sm text-slate-600">
            Browse all 19 departments, 47 academic years, and 2,640 indexed past question papers—or
            filter and search at any scope (All, Department, or Department + Year).
          </p>
        </div>

        <div className="flex flex-wrap gap-2 self-start sm:self-auto shrink-0">
          {(["CSE", "AIML"] as const).map((code) => {
            const target = communities.find((c) => c.code === code);
            if (!target) return null;
            return (
              <Button
                key={code}
                variant="outline"
                size="sm"
                className="bg-white"
                onClick={() => {
                  setQuery("");
                  setScopeCommunityId("all");
                  setScopeCollectionId("all");
                  setScopeYear("all");
                  setSearchResults(null);
                  void openCommunity(target);
                }}
              >
                <Building2 className="size-4 mr-1.5 text-indigo-600" />
                Jump to {code}
              </Button>
            );
          })}
        </div>
      </div>

      {/* Scoped Search Bar */}
      <Card className="bg-white border-slate-200 shadow-xs">
        <CardContent className="p-4 space-y-3">
          <div className="flex flex-col md:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="size-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={query}
                onChange={(e) => {
                  const val = e.target.value;
                  setQuery(val);
                  if (
                    val.trim().length === 0 &&
                    scopeCommunityId === "all" &&
                    scopeCollectionId === "all" &&
                    scopeYear === "all"
                  ) {
                    setSearchResults(null);
                    setSearching(false);
                  }
                }}
                placeholder="Search subject or course (e.g., Data Structures, Theory of Computation, DBMS)..."
                className="pl-10 pr-8"
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear library search"
                  onClick={() => {
                    setQuery("");
                    if (
                      scopeCommunityId === "all" &&
                      scopeCollectionId === "all" &&
                      scopeYear === "all"
                    ) {
                      setSearchResults(null);
                      setSearching(false);
                    }
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:flex gap-2">
              <Select
                value={scopeCommunityId}
                onValueChange={handleScopeCommunityChange}
              >
                <SelectTrigger className="w-full sm:w-52 bg-white">
                  <SelectValue placeholder="All Departments">
                    {(val: string) => {
                      if (!val || val === "all") return "All Departments";
                      const found = communities.find((c) => String(c.id) === val);
                      return found
                        ? found.code
                          ? `${found.code} · ${found.name}`
                          : found.name
                        : "All Departments";
                    }}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Departments</SelectItem>
                  {communities.map((c) => (
                    <SelectItem key={c.id} value={String(c.id)}>
                      {c.code ? `${c.code} · ${c.name}` : c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {scopeCollections.length > 0 && (
                <Select
                  value={scopeCollectionId}
                  onValueChange={(v) => setScopeCollectionId(v ?? "all")}
                >
                  <SelectTrigger className="w-full sm:w-36 bg-white">
                    <SelectValue placeholder="All Years">
                      {(val: string) => {
                        if (!val || val === "all") return "All Years";
                        const found = scopeCollections.find((col) => String(col.id) === val);
                        return found ? found.name : "All Years";
                      }}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Years</SelectItem>
                    {scopeCollections.map((col) => (
                      <SelectItem key={col.id} value={String(col.id)}>
                        {col.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              <Select
                value={scopeYear}
                onValueChange={(v) => {
                  const next = v ?? "all";
                  setScopeYear(next);
                  if (
                    next === "all" &&
                    query.trim().length === 0 &&
                    scopeCommunityId === "all" &&
                    scopeCollectionId === "all"
                  ) {
                    setSearchResults(null);
                    setSearching(false);
                  }
                }}
              >
                <SelectTrigger className="w-full sm:w-28 bg-white">
                  <SelectValue placeholder="Any Year">
                    {(val: string) => (!val || val === "all" ? "Any Year" : val)}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Any Year</SelectItem>
                  {[2026, 2025, 2024, 2023, 2022, 2021, 2016].map((yr) => (
                    <SelectItem key={yr} value={String(yr)}>
                      {yr}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Search / Filter Results Mode */}
      {hasSearchOrFilter ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-700">
              {searching
                ? "Searching archive..."
                : `${searchResults?.length ?? 0} matching course${
                    searchResults?.length === 1 ? "" : "s"
                  }${searchResults?.length === 60 ? " (top 60 shown)" : ""}`}
            </h2>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setQuery("");
                setScopeCommunityId("all");
                setScopeCollectionId("all");
                setScopeYear("all");
                setScopeCollections([]);
                setSearchResults(null);
              }}
              className="text-xs h-7"
            >
              Reset Filter
            </Button>
          </div>

          {searching ? (
            <div className="space-y-3">
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
            </div>
          ) : searchResults && searchResults.length > 0 ? (
            <div className="grid grid-cols-1 gap-3">
              {searchResults.map((item) => (
                <Card key={item.id} className="bg-white border-slate-200">
                  <CardHeader className="pb-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <CardTitle className="text-base">{item.title}</CardTitle>
                      <div className="flex flex-wrap gap-1.5">
                        <Badge variant="secondary" className="text-xs">
                          {item.community_code ?? item.community_name}
                        </Badge>
                        {item.collection_name && (
                          <Badge variant="outline" className="text-xs">
                            {item.collection_name}
                          </Badge>
                        )}
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-2 pt-0">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {(item.bitstreams ?? []).map((f) => (
                        <div
                          key={f.uuid}
                          className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-medium text-slate-900 truncate">
                              {f.filename ?? "Question Paper.pdf"}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {f.date_issued ?? f.exam_year ?? "Paper"} ·{" "}
                              {formatBytes(f.size_bytes)}
                            </div>
                          </div>
                          <PdfLinkActions url={f.download_url} openLabel="PDF" compact />
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : (
            <Card className="bg-white">
              <CardContent className="p-8 text-center text-sm text-slate-500">
                No matching subjects found in this scope. Try broadening to &ldquo;All
                Departments&rdquo;.
              </CardContent>
            </Card>
          )}
        </div>
      ) : (
        /* Hierarchical Browse Mode */
        <div className="space-y-4">
          {/* Breadcrumbs */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl px-3.5 py-2.5">
            <button
              onClick={resetToAllDepartments}
              className={`font-medium hover:text-indigo-700 ${
                !browseCommunity ? "text-indigo-700 font-semibold" : "text-slate-600"
              }`}
            >
              All Departments ({communities.length})
            </button>

            {browseCommunity && (
              <>
                <ChevronRight className="size-4 text-slate-400" />
                <button
                  onClick={() => openCommunity(browseCommunity)}
                  className={`font-medium hover:text-indigo-700 ${
                    !browseCollection && !browseItem
                      ? "text-indigo-700 font-semibold"
                      : "text-slate-600"
                  }`}
                >
                  {browseCommunity.name}
                </button>
              </>
            )}

            {browseCollection && (
              <>
                <ChevronRight className="size-4 text-slate-400" />
                <button
                  onClick={() => openCollection(browseCollection)}
                  className={`font-medium hover:text-indigo-700 ${
                    !browseItem ? "text-indigo-700 font-semibold" : "text-slate-600"
                  }`}
                >
                  {browseCollection.name}
                </button>
              </>
            )}

            {browseItem && (
              <>
                <ChevronRight className="size-4 text-slate-400" />
                <span className="font-semibold text-indigo-700 truncate">
                  {browseItem.title}
                </span>
              </>
            )}
          </div>

          {browseError && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs text-rose-800 flex items-center justify-between gap-2">
              <span>{browseError}</span>
              <button
                type="button"
                onClick={() => setBrowseError(null)}
                className="font-semibold hover:underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {browseLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          ) : browseItem ? (
            /* Step 4: Files in selected Subject */
            <Card className="bg-white border-slate-200">
              <CardHeader className="pb-3 flex flex-row items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-lg">{browseItem.title}</CardTitle>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {browseCommunity?.name}
                    {browseCollection ? ` · ${browseCollection.name}` : ""} · {browseFiles.length}{" "}
                    file{browseFiles.length === 1 ? "" : "s"}
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={() => setBrowseItem(null)}>
                  Back to Subjects
                </Button>
              </CardHeader>
              <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {browseFiles.map((f) => (
                  <div
                    key={f.uuid}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <FileText className="size-4 text-indigo-600 mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 truncate">
                          {f.filename ?? "Question Paper.pdf"}
                        </div>
                        <div className="text-xs text-slate-500">
                          {f.date_issued ?? f.exam_year ?? "Archive"} · {formatBytes(f.size_bytes)}
                        </div>
                        {f.author && (
                          <div className="text-[11px] text-slate-400 truncate">{f.author}</div>
                        )}
                      </div>
                    </div>
                    <PdfLinkActions url={f.download_url} openLabel="PDF" compact />
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : browseCommunity && browseCollections.length > 0 && !browseCollection ? (
            /* Step 2: Academic Years / Collections inside Department */
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-500">
                  {browseCollections.length} academic collection
                  {browseCollections.length === 1 ? "" : "s"} in {browseCommunity.name}
                </span>
                <Button variant="outline" size="sm" onClick={resetToAllDepartments}>
                  All Departments
                </Button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {browseCollections.map((col) => (
                <button
                  key={col.id}
                  onClick={() => openCollection(col)}
                  className="text-left group"
                >
                  <Card className="bg-white border-slate-200 hover:border-indigo-300 hover:shadow-sm transition-all">
                    <CardContent className="p-4 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="size-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                          <Calendar className="size-5" />
                        </div>
                        <div>
                          <div className="font-semibold text-slate-900 group-hover:text-indigo-700">
                            {col.name}
                          </div>
                          <div className="text-xs text-slate-500">
                            {col.item_count} subjects · {col.file_count} papers
                          </div>
                        </div>
                      </div>
                      <ChevronRight className="size-4 text-slate-400 group-hover:text-indigo-600" />
                    </CardContent>
                  </Card>
                </button>
              ))}
              </div>
            </div>
          ) : browseCommunity ? (
            /* Step 3: Subjects/Courses inside selected Collection (or First Year / Placement) */
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {browseItems.length > 10 ? (
                  <div className="relative flex-1 max-w-md">
                    <Search className="size-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <Input
                      value={folderFilter}
                      onChange={(e) => setFolderFilter(e.target.value)}
                      placeholder={`Filter ${browseItems.length} subjects in ${
                        browseCollection?.name ?? browseCommunity.name
                      }...`}
                      className="pl-9 bg-white h-9 text-sm"
                    />
                  </div>
                ) : (
                  <span className="text-xs text-slate-500">
                    {browseItems.length} subject{browseItems.length === 1 ? "" : "s"}
                  </span>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    browseCollections.length > 0
                      ? void openCommunity(browseCommunity)
                      : resetToAllDepartments()
                  }
                >
                  {browseCollections.length > 0 ? "Back to Years" : "All Departments"}
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {filteredBrowseItems.map((it) => (
                  <button
                    key={it.id}
                    onClick={() => openItem(it)}
                    className="text-left group"
                  >
                    <Card className="h-full bg-white border-slate-200 hover:border-indigo-300 hover:shadow-sm transition-all">
                      <CardContent className="p-4 flex flex-col justify-between h-full gap-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <FolderOpen className="size-4 text-indigo-600 mt-0.5 shrink-0" />
                            <span className="font-semibold text-sm text-slate-900 group-hover:text-indigo-700 line-clamp-2">
                              {it.title}
                            </span>
                          </div>
                          <ChevronRight className="size-4 text-slate-400 shrink-0" />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs text-slate-500">
                          <span>{it.file_count} files</span>
                          <div className="flex gap-1">
                            {it.years.slice(0, 3).map((y) => (
                              <Badge key={y} variant="outline" className="text-[10px] py-0">
                                {y}
                              </Badge>
                            ))}
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            /* Step 1: All 19 Departments */
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {communities.map((comm) => (
                <button
                  key={comm.id}
                  onClick={() => openCommunity(comm)}
                  className="text-left group"
                >
                  <Card className="h-full bg-white border-slate-200 hover:border-indigo-300 hover:shadow-sm transition-all">
                    <CardContent className="p-4 flex items-center justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="size-10 rounded-xl bg-slate-100 text-slate-700 group-hover:bg-indigo-50 group-hover:text-indigo-700 flex items-center justify-center shrink-0 transition-colors">
                          <Building2 className="size-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            {comm.code && (
                              <Badge variant="secondary" className="font-mono text-[10px] py-0">
                                {comm.code}
                              </Badge>
                            )}
                          </div>
                          <div className="font-semibold text-sm text-slate-900 group-hover:text-indigo-700 line-clamp-2 mt-0.5">
                            {comm.name}
                          </div>
                          <div className="text-xs text-slate-500 mt-1">
                            {comm.item_count} subjects · {comm.file_count} papers
                          </div>
                        </div>
                      </div>
                      <ChevronRight className="size-4 text-slate-400 group-hover:text-indigo-600 shrink-0" />
                    </CardContent>
                  </Card>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
