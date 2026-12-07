import { getDb, handleOptions, inferDeptForCourse, jsonError, jsonOk, safeJsonParse } from "@/lib/db";

export function OPTIONS() {
  return handleOptions();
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
  topic_title: string;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ code: string }> },
) {
  try {
    const { code } = await context.params;
    const courseCode = code.trim().toUpperCase();
    const url = new URL(request.url);
    const deptCode = inferDeptForCourse(courseCode, url.searchParams.get("dept"));
    if (!deptCode) {
      return jsonError("dept must be CSE or AIML");
    }
    const unitsParam = url.searchParams.get("units");
    const marksType = (url.searchParams.get("marksType") ?? "all").toLowerCase();
    const bl = url.searchParams.get("bl")?.toUpperCase() ?? null;
    const co = url.searchParams.get("co")?.toUpperCase() ?? null;

    let selectedUnits = [1, 2, 3, 4, 5];
    if (unitsParam && unitsParam.trim().toLowerCase() !== "all") {
      const parsed = unitsParam
        .split(",")
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 5);
      if (parsed.length > 0) {
        selectedUnits = Array.from(new Set(parsed)).sort((a, b) => a - b);
      }
    }

    const unitPlaceholders = selectedUnits.map(() => "?").join(", ");
    const whereParts = ["q.dept_code = ?", "q.course_code = ?", `q.unit_no IN (${unitPlaceholders})`];
    const params: (string | number)[] = [deptCode, courseCode, ...selectedUnits];

    if (marksType === "short") {
      whereParts.push("q.marks IS NOT NULL AND q.marks <= 4");
    } else if (marksType === "long") {
      whereParts.push("q.marks IS NOT NULL AND q.marks > 4");
    }
    if (bl) {
      whereParts.push("q.bloom_level = ?");
      params.push(bl);
    }
    if (co) {
      whereParts.push("q.cos_json LIKE ?");
      params.push(`%"${co}"%`);
    }

    const db = getDb();
    const res = await db
      .prepare(
        `SELECT q.*, n.title AS topic_title
         FROM questions q
         JOIN syllabus_nodes n ON n.node_id = q.node_id
         WHERE ${whereParts.join(" AND ")}
         ORDER BY q.unit_no ASC, q.is_cross_dept ASC, q.exam_year DESC, q.q_path ASC`,
      )
      .bind(...params)
      .all<QuestionRow>();

    return jsonOk({
      dept_code: deptCode,
      course_code: courseCode,
      selected_units: selectedUnits,
      marks_type: marksType,
      total: res.results.length,
      questions: res.results.map((q) => ({
        ...q,
        is_cross_dept: Boolean(q.is_cross_dept),
        inherited_meta: Boolean(q.inherited_meta),
        cos: safeJsonParse<string[]>(q.cos_json, []),
      })),
    });
  } catch (err) {
    console.error(JSON.stringify({ event: "course_questions_error", error: String(err) }));
    return jsonError("Failed to fetch course questions", 500);
  }
}
