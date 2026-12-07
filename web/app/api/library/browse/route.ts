import { getDb, handleOptions, jsonError, jsonOk, safeJsonParse } from "@/lib/db";

export function OPTIONS() {
  return handleOptions();
}

interface CommunityRow {
  id: number;
  code: string | null;
  name: string;
  collection_count: number;
  item_count: number;
  file_count: number;
}

interface CollectionRow {
  id: number;
  community_id: number;
  name: string;
  item_count: number;
  file_count: number;
}

interface ItemRow {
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
  mime_type: string | null;
  author: string | null;
  date_issued: string | null;
  exam_year: number | null;
  item_num: number | null;
  download_url: string;
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const communityIdRaw = url.searchParams.get("communityId");
    const collectionIdRaw = url.searchParams.get("collectionId");
    const itemIdRaw = url.searchParams.get("itemId");

    const db = getDb();

    // 1. Specific item + bitstreams
    if (itemIdRaw) {
      const itemId = Number(itemIdRaw);
      if (!Number.isInteger(itemId) || itemId <= 0) {
        return jsonError("Invalid itemId");
      }
      const item = await db
        .prepare(
          "SELECT id, community_id, collection_id, title, community_name, community_code, collection_name, author_names, years_json, file_count FROM items WHERE id = ?",
        )
        .bind(itemId)
        .first<ItemRow>();

      if (!item) return jsonError("Item not found", 404);

      const filesRes = await db
        .prepare(
          "SELECT uuid, item_id, filename, size_bytes, mime_type, author, date_issued, exam_year, item_num, download_url FROM bitstreams WHERE item_id = ? ORDER BY exam_year DESC, date_issued DESC, filename ASC",
        )
        .bind(itemId)
        .all<BitstreamRow>();

      return jsonOk({
        item: {
          ...item,
          years: safeJsonParse<number[]>(item.years_json, []),
        },
        bitstreams: filesRes.results,
      });
    }

    // 2. Specific community (+ optional collection)
    if (communityIdRaw) {
      const communityId = Number(communityIdRaw);
      if (!Number.isInteger(communityId) || communityId <= 0) {
        return jsonError("Invalid communityId");
      }
      const community = await db
        .prepare(
          "SELECT id, code, name, collection_count, item_count, file_count FROM communities WHERE id = ?",
        )
        .bind(communityId)
        .first<CommunityRow>();

      if (!community) return jsonError("Community not found", 404);

      const collectionsRes = await db
        .prepare(
          "SELECT id, community_id, name, item_count, file_count FROM collections WHERE community_id = ? ORDER BY name ASC",
        )
        .bind(communityId)
        .all<CollectionRow>();

      const collectionId = collectionIdRaw ? Number(collectionIdRaw) : null;
      if (collectionIdRaw && (!Number.isInteger(collectionId) || (collectionId ?? 0) <= 0)) {
        return jsonError("Invalid collectionId");
      }

      let itemsRes;
      if (collectionId !== null) {
        itemsRes = await db
          .prepare(
            "SELECT id, community_id, collection_id, title, community_name, community_code, collection_name, author_names, years_json, file_count FROM items WHERE community_id = ? AND collection_id = ? ORDER BY title ASC",
          )
          .bind(communityId, collectionId)
          .all<ItemRow>();
      } else if (collectionsRes.results.length === 0) {
        // Communities like First Year & Placement have collection_id = NULL
        itemsRes = await db
          .prepare(
            "SELECT id, community_id, collection_id, title, community_name, community_code, collection_name, author_names, years_json, file_count FROM items WHERE community_id = ? ORDER BY title ASC",
          )
          .bind(communityId)
          .all<ItemRow>();
      } else {
        itemsRes = { results: [] as ItemRow[] };
      }

      return jsonOk({
        community,
        collections: collectionsRes.results,
        selectedCollectionId: collectionId,
        items: itemsRes.results.map((it) => ({
          ...it,
          years: safeJsonParse<number[]>(it.years_json, []),
        })),
      });
    }

    // 3. Top-level communities list
    const commsRes = await db
      .prepare(
        "SELECT id, code, name, collection_count, item_count, file_count FROM communities ORDER BY name ASC",
      )
      .all<CommunityRow>();

    return jsonOk({
      communities: commsRes.results,
    });
  } catch (err) {
    console.error(JSON.stringify({ event: "library_browse_error", error: String(err) }));
    return jsonError("Failed to load library directory", 500);
  }
}
