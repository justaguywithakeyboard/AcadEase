import { getDb, handleOptions, jsonError, jsonOk, safeJsonParse } from "@/lib/db";

export function OPTIONS() {
  return handleOptions();
}

interface NodeRow {
  node_id: string;
  dept_code: string;
  course_code: string;
  parent_id: string | null;
  level: "unit" | "main_topic" | "sub_topic" | "leaf_topic";
  unit_no: number;
  title: string;
  question_count: number;
  distinct_papers_count: number;
  total_marks: number;
  bloom_counts_json: string;
  co_counts_json: string;
  years_asked_json: string;
  high_yield_score: number;
}

interface QuestionRow {
  question_id: string;
  course_code: string;
  node_id: string;
  sub_topic_id: string;
  main_topic_id: string;
  unit_no: number;
  paper_id: string;
  bitstream_uuid: string;
  download_url: string;
  paper_code: string | null;
  paper_title: string;
  exam_session: string | null;
  exam_year: number | null;
  source_dept: string;
  is_cross_dept: number;
  source_label: string;
  q_path: string;
  part: string | null;
  paper_unit: number | null;
  parent_prompt: string | null;
  text: string;
  full_prompt: string;
  marks: number | null;
  bloom_level: string | null;
  cos_json: string;
  inherited_meta: number;
  match_score: number;
  match_confidence: string;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ nodeId: string }> },
) {
  try {
    const { nodeId } = await context.params;
    const url = new URL(request.url);
    const bl = url.searchParams.get("bl")?.toUpperCase() ?? null;
    const co = url.searchParams.get("co")?.toUpperCase() ?? null;
    const sourceDept = url.searchParams.get("source")?.toUpperCase() ?? null;
    const marksType = (url.searchParams.get("marksType") ?? "all").toLowerCase();

    const db = getDb();
    const node = await db
      .prepare("SELECT * FROM syllabus_nodes WHERE node_id = ?")
      .bind(nodeId)
      .first<NodeRow>();

    if (!node) {
      return jsonError("Syllabus node not found", 404);
    }

    // Build breadcrumbs walking parent_id up to unit
    const breadcrumbs: { node_id: string; level: string; title: string }[] = [
      { node_id: node.node_id, level: node.level, title: node.title },
    ];
    let curParent = node.parent_id;
    while (curParent) {
      const p = await db
        .prepare("SELECT node_id, parent_id, level, title FROM syllabus_nodes WHERE node_id = ?")
        .bind(curParent)
        .first<{ node_id: string; parent_id: string | null; level: string; title: string }>();
      if (!p) break;
      breadcrumbs.unshift({ node_id: p.node_id, level: p.level, title: p.title });
      curParent = p.parent_id;
    }

    let colName = "node_id";
    let filterVal: string | number = node.node_id;
    if (node.level === "sub_topic") colName = "sub_topic_id";
    else if (node.level === "main_topic") colName = "main_topic_id";
    else if (node.level === "unit") {
      colName = "unit_no";
      filterVal = node.unit_no;
    }

    const whereParts = ["dept_code = ?", "course_code = ?", `${colName} = ?`];
    const params: (string | number)[] = [node.dept_code, node.course_code, filterVal];

    if (bl) {
      whereParts.push("bloom_level = ?");
      params.push(bl);
    }
    if (co) {
      whereParts.push("cos_json LIKE ?");
      params.push(`%"${co}"%`);
    }
    if (sourceDept) {
      whereParts.push("source_dept = ?");
      params.push(sourceDept);
    }
    if (marksType === "short") {
      whereParts.push("marks IS NOT NULL AND marks <= 4");
    } else if (marksType === "long") {
      whereParts.push("marks IS NOT NULL AND marks > 4");
    }

    const qRes = await db
      .prepare(
        `SELECT * FROM questions WHERE ${whereParts.join(" AND ")} ORDER BY is_cross_dept ASC, exam_year DESC, paper_code ASC, q_path ASC`,
      )
      .bind(...params)
      .all<QuestionRow>();

    return jsonOk({
      node: {
        ...node,
        bloom_counts: safeJsonParse<Record<string, number>>(node.bloom_counts_json, {}),
        co_counts: safeJsonParse<Record<string, number>>(node.co_counts_json, {}),
        years_asked: safeJsonParse<number[]>(node.years_asked_json, []),
      },
      breadcrumbs,
      total: qRes.results.length,
      questions: qRes.results.map((q) => ({
        ...q,
        is_cross_dept: Boolean(q.is_cross_dept),
        inherited_meta: Boolean(q.inherited_meta),
        cos: safeJsonParse<string[]>(q.cos_json, []),
      })),
    });
  } catch (err) {
    console.error(JSON.stringify({ event: "topics_node_error", error: String(err) }));
    return jsonError("Failed to fetch topic questions", 500);
  }
}
