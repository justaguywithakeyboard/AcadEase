import { getDb, handleOptions, jsonError, jsonOk, parseTopicDept, safeJsonParse, sanitizeFtsQuery } from "@/lib/db";

export function OPTIONS() {
  return handleOptions();
}

interface QuestionSearchRow {
  question_id: string;
  dept_code: string;
  course_code: string;
  node_id: string;
  unit_no: number;
  paper_code: string | null;
  paper_title: string;
  exam_session: string | null;
  exam_year: number | null;
  source_dept: string;
  is_cross_dept: number;
  source_label: string;
  q_path: string;
  full_prompt: string;
  marks: number | null;
  bloom_level: string | null;
  cos_json: string;
  download_url: string;
  topic_title: string;
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const qRaw = (url.searchParams.get("q") ?? "").trim();
    const deptParam = url.searchParams.get("dept");
    const deptCode = deptParam ? parseTopicDept(deptParam, null) : null;
    if (deptParam && !deptCode) {
      return jsonError("dept must be CSE or AIML");
    }
    const courseCode = url.searchParams.get("courseCode")?.trim().toUpperCase() ?? null;
    const limitRaw = Number(url.searchParams.get("limit") ?? "30");
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.trunc(limitRaw), 1), 80) : 30;

    const ftsQuery = sanitizeFtsQuery(qRaw);
    if (!ftsQuery) {
      return jsonOk({ query: qRaw, total: 0, questions: [] });
    }

    const db = getDb();
    const whereParts = ["questions_fts MATCH ?"];
    const params: (string | number)[] = [ftsQuery];

    if (deptCode) {
      whereParts.push("f.dept_code = ?");
      params.push(deptCode);
    }
    if (courseCode) {
      whereParts.push("f.course_code = ?");
      params.push(courseCode);
    }
    params.push(limit);

    const res = await db
      .prepare(
        `SELECT q.question_id, q.dept_code, q.course_code, q.node_id, q.unit_no,
                q.paper_code, q.paper_title, q.exam_session, q.exam_year,
                q.source_dept, q.is_cross_dept, q.source_label, q.q_path,
                q.full_prompt, q.marks, q.bloom_level, q.cos_json, q.download_url,
                n.title AS topic_title
         FROM questions_fts f
         JOIN questions q ON q.question_id = f.question_id
         JOIN syllabus_nodes n ON n.node_id = q.node_id
         WHERE ${whereParts.join(" AND ")}
         ORDER BY bm25(questions_fts), q.exam_year DESC
         LIMIT ?`,
      )
      .bind(...params)
      .all<QuestionSearchRow>();

    return jsonOk({
      query: qRaw,
      deptCode,
      courseCode,
      total: res.results.length,
      questions: res.results.map((q) => ({
        ...q,
        is_cross_dept: Boolean(q.is_cross_dept),
        cos: safeJsonParse<string[]>(q.cos_json, []),
      })),
    });
  } catch (err) {
    console.error(JSON.stringify({ event: "topics_search_error", error: String(err) }));
    return jsonError("Topics search failed", 500);
  }
}
