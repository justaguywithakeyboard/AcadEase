import { getDb, handleOptions, jsonError, jsonOk, safeJsonParse, sanitizeFtsQuery } from "@/lib/db";

export function OPTIONS() {
  return handleOptions();
}

interface SearchItemRow {
  id: number;
  community_id: number;
  collection_id: number | null;
  title: string;
  community_name: string;
  community_code: string | null;
  collection_name: string | null;
  author_names: string;
  years_json: string;
  file_count: number;
}

interface BitstreamRow {
  uuid: string;
  item_id: number;
  filename: string | null;
  size_bytes: number | null;
  author: string | null;
  date_issued: string | null;
  exam_year: number | null;
  download_url: string;
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const qRaw = (url.searchParams.get("q") ?? "").trim();
    const communityIdRaw = url.searchParams.get("communityId");
    const collectionIdRaw = url.searchParams.get("collectionId");
    const yearRaw = url.searchParams.get("year");
    const limitRaw = Number(url.searchParams.get("limit") ?? "40");
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.trunc(limitRaw), 1), 100) : 40;

    const communityId = communityIdRaw ? Number(communityIdRaw) : null;
    const collectionId = collectionIdRaw ? Number(collectionIdRaw) : null;
    const year = yearRaw ? Number(yearRaw) : null;

    if (communityIdRaw && (!Number.isInteger(communityId) || (communityId ?? 0) <= 0)) {
      return jsonError("Invalid communityId");
    }
    if (collectionIdRaw && (!Number.isInteger(collectionId) || (collectionId ?? 0) <= 0)) {
      return jsonError("Invalid collectionId");
    }
    if (yearRaw && (!Number.isInteger(year) || (year ?? 0) < 1990 || (year ?? 0) > 2100)) {
      return jsonError("Invalid year");
    }

    const db = getDb();
    const ftsQuery = sanitizeFtsQuery(qRaw);

    let items: SearchItemRow[] = [];

    if (ftsQuery) {
      const whereParts = ["items_fts MATCH ?"];
      const params: (string | number)[] = [ftsQuery];

      if (communityId !== null) {
        whereParts.push("f.community_id = ?");
        params.push(communityId);
      }
      if (collectionId !== null) {
        whereParts.push("f.collection_id = ?");
        params.push(collectionId);
      }
      if (year !== null) {
        whereParts.push("i.years_json LIKE ?");
        params.push(`%${year}%`);
      }

      params.push(limit);

      const sql = `
        SELECT i.id, i.community_id, i.collection_id, i.title,
               i.community_name, i.community_code, i.collection_name,
               i.author_names, i.years_json, i.file_count
        FROM items_fts f
        JOIN items i ON i.id = f.item_id
        WHERE ${whereParts.join(" AND ")}
        ORDER BY bm25(items_fts), i.title ASC
        LIMIT ?
      `;
      const res = await db.prepare(sql).bind(...params).all<SearchItemRow>();
      items = res.results;
    } else {
      const whereParts: string[] = [];
      const params: (string | number)[] = [];

      if (qRaw.length > 0) {
        whereParts.push("(title LIKE ? OR author_names LIKE ?)");
        params.push(`%${qRaw}%`, `%${qRaw}%`);
      }
      if (communityId !== null) {
        whereParts.push("community_id = ?");
        params.push(communityId);
      }
      if (collectionId !== null) {
        whereParts.push("collection_id = ?");
        params.push(collectionId);
      }
      if (year !== null) {
        whereParts.push("years_json LIKE ?");
        params.push(`%${year}%`);
      }

      const whereSql = whereParts.length > 0 ? `WHERE ${whereParts.join(" AND ")}` : "";
      params.push(limit);

      const sql = `
        SELECT id, community_id, collection_id, title,
               community_name, community_code, collection_name,
               author_names, years_json, file_count
        FROM items
        ${whereSql}
        ORDER BY file_count DESC, title ASC
        LIMIT ?
      `;
      const res = await db.prepare(sql).bind(...params).all<SearchItemRow>();
      items = res.results;
    }

    // Fetch bitstreams for matched items in one query
    const filesByItem = new Map<number, BitstreamRow[]>();
    if (items.length > 0) {
      const placeholders = items.map(() => "?").join(", ");
      const itemIds = items.map((i) => i.id);
      let bsSql = `
        SELECT uuid, item_id, filename, size_bytes, author, date_issued, exam_year, download_url
        FROM bitstreams
        WHERE item_id IN (${placeholders})
      `;
      const bsParams: (string | number)[] = [...itemIds];
      if (year !== null) {
        bsSql += " AND exam_year = ?";
        bsParams.push(year);
      }
      bsSql += " ORDER BY exam_year DESC, date_issued DESC, filename ASC";
      const bsRes = await db.prepare(bsSql).bind(...bsParams).all<BitstreamRow>();
      for (const b of bsRes.results) {
        const list = filesByItem.get(b.item_id) ?? [];
        list.push(b);
        filesByItem.set(b.item_id, list);
      }
    }

    return jsonOk({
      query: qRaw,
      scope: { communityId, collectionId, year },
      total: items.length,
      results: items.map((it) => ({
        ...it,
        years: safeJsonParse<number[]>(it.years_json, []),
        bitstreams: filesByItem.get(it.id) ?? [],
      })),
    });
  } catch (err) {
    console.error(JSON.stringify({ event: "library_search_error", error: String(err) }));
    return jsonError("Library search failed", 500);
  }
}
