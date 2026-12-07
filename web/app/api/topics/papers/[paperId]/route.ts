import { getDb, handleOptions, inferDeptForCourse, jsonError, jsonOk, safeJsonParse } from "@/lib/db";

export function OPTIONS() {
  return handleOptions();
}

interface PaperMetaRow {
  paper_id: string;
  dept_code: string;
  course_code: string;
  bitstream_uuid: string;
  download_url: string;
  paper_code: string | null;
  paper_title: string;
  exam_session: string | null;
  exam_year: number | null;
  source_dept: string;
  is_cross_dept: number;
  source_label: string;
  is_partial_paper: number;
  mapped_questions: number;
}

interface PaperQuestionRow {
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
  topic_title: string;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ paperId: string }> },
) {
  try {
    const { paperId } = await context.params;
    const url = new URL(request.url);
    const courseCode = url.searchParams.get("courseCode")?.trim().toUpperCase() ?? null;
    const explicitDept = url.searchParams.get("dept");
    const deptCode = courseCode ? inferDeptForCourse(courseCode, explicitDept) : explicitDept?.trim().toUpperCase() ?? null;

    const db = getDb();
    let paperQuery;
    if (courseCode && deptCode) {
      paperQuery = db
        .prepare("SELECT * FROM parsed_papers WHERE paper_id = ? AND dept_code = ? AND course_code = ?")
        .bind(paperId, deptCode, courseCode);
    } else if (courseCode) {
      paperQuery = db
        .prepare("SELECT * FROM parsed_papers WHERE paper_id = ? AND course_code = ? LIMIT 1")
        .bind(paperId, courseCode);
    } else if (deptCode) {
      paperQuery = db
        .prepare("SELECT * FROM parsed_papers WHERE paper_id = ? AND dept_code = ? LIMIT 1")
        .bind(paperId, deptCode);
    } else {
      paperQuery = db.prepare("SELECT * FROM parsed_papers WHERE paper_id = ? LIMIT 1").bind(paperId);
    }

    const paper = await paperQuery.first<PaperMetaRow>();
    if (!paper) {
      return jsonError("Paper not found", 404);
    }

    const qRes = await db
      .prepare(
        `SELECT q.*, n.title AS topic_title
         FROM questions q
         JOIN syllabus_nodes n ON n.node_id = q.node_id
         WHERE q.paper_id = ? AND q.dept_code = ? AND q.course_code = ?
         ORDER BY
           CASE WHEN q.part = 'PART-A' THEN 0 ELSE 1 END,
           COALESCE(q.paper_unit, q.unit_no) ASC,
           q.id ASC`,
      )
      .bind(paperId, paper.dept_code, paper.course_code)
      .all<PaperQuestionRow>();

    return jsonOk({
      paper: {
        ...paper,
        is_cross_dept: Boolean(paper.is_cross_dept),
        is_partial_paper: Boolean(paper.is_partial_paper),
      },
      total: qRes.results.length,
      questions: qRes.results.map((q) => ({
        ...q,
        is_cross_dept: Boolean(q.is_cross_dept),
        inherited_meta: Boolean(q.inherited_meta),
        cos: safeJsonParse<string[]>(q.cos_json, []),
      })),
    });
  } catch (err) {
    console.error(JSON.stringify({ event: "paper_reader_error", error: String(err) }));
    return jsonError("Failed to fetch paper breakdown", 500);
  }
}
