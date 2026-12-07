import { getDb, handleOptions, inferDeptForCourse, jsonError, jsonOk, safeJsonParse } from "@/lib/db";

export function OPTIONS() {
  return handleOptions();
}

interface CourseRow {
  dept_code: string;
  dept_name: string;
  course_code: string;
  course_name: string;
  semester: number;
  strategy_note: string;
  has_cross_dept_sources: number;
  source_badges_json: string;
  papers_used_count: number;
  leaf_topics_total: number;
  leaf_topics_covered: number;
  question_count: number;
  distinct_papers_count: number;
  total_marks: number;
  bloom_counts_json: string;
  co_counts_json: string;
}

interface CoRow {
  co_code: string;
  description: string;
}

interface NodeRow {
  node_id: string;
  parent_id: string | null;
  level: "unit" | "main_topic" | "sub_topic" | "leaf_topic";
  unit_no: number;
  sort_order: number;
  title: string;
  question_count: number;
  distinct_papers_count: number;
  total_marks: number;
  bloom_counts_json: string;
  co_counts_json: string;
  years_asked_json: string;
  high_yield_score: number;
}

interface PaperRow {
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
  is_partial_paper: number;
  mapped_questions: number;
}

interface MarkSplitRow {
  short_count: number;
  long_count: number;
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

    let selectedUnits = [1, 2, 3, 4, 5];
    if (unitsParam && unitsParam.trim().toLowerCase() !== "all") {
      const parsed = unitsParam
        .split(",")
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 5);
      if (parsed.length === 0) {
        return jsonError("units must be comma-separated integers between 1 and 5");
      }
      selectedUnits = Array.from(new Set(parsed)).sort((a, b) => a - b);
    }

    const db = getDb();
    const course = await db
      .prepare("SELECT * FROM syllabus_courses WHERE dept_code = ? AND course_code = ?")
      .bind(deptCode, courseCode)
      .first<CourseRow>();

    if (!course) {
      return jsonError("Course not found", 404);
    }

    const unitPlaceholders = selectedUnits.map(() => "?").join(", ");
    const [coRes, nodesRes, allUnitsRes, papersRes, markSplit] = await Promise.all([
      db
        .prepare("SELECT co_code, description FROM course_outcomes WHERE dept_code = ? AND course_code = ? ORDER BY co_code ASC")
        .bind(deptCode, courseCode)
        .all<CoRow>(),
      db
        .prepare(
          `SELECT node_id, parent_id, level, unit_no, sort_order, title,
                  question_count, distinct_papers_count, total_marks,
                  bloom_counts_json, co_counts_json, years_asked_json, high_yield_score
           FROM syllabus_nodes
           WHERE dept_code = ? AND course_code = ? AND unit_no IN (${unitPlaceholders})
           ORDER BY unit_no ASC, sort_order ASC`,
        )
        .bind(deptCode, courseCode, ...selectedUnits)
        .all<NodeRow>(),
      db
        .prepare(
          "SELECT unit_no, title, question_count, total_marks, high_yield_score FROM syllabus_nodes WHERE dept_code = ? AND course_code = ? AND level = 'unit' ORDER BY unit_no ASC",
        )
        .bind(deptCode, courseCode)
        .all<{ unit_no: number; title: string; question_count: number; total_marks: number; high_yield_score: number }>(),
      db
        .prepare(
          "SELECT paper_id, bitstream_uuid, download_url, paper_code, paper_title, exam_session, exam_year, source_dept, is_cross_dept, source_label, is_partial_paper, mapped_questions FROM parsed_papers WHERE dept_code = ? AND course_code = ? ORDER BY is_cross_dept ASC, exam_year DESC",
        )
        .bind(deptCode, courseCode)
        .all<PaperRow>(),
      db
        .prepare(
          `SELECT
             SUM(CASE WHEN marks IS NOT NULL AND marks <= 4 THEN 1 ELSE 0 END) AS short_count,
             SUM(CASE WHEN marks IS NOT NULL AND marks > 4 THEN 1 ELSE 0 END) AS long_count
           FROM questions
           WHERE dept_code = ? AND course_code = ? AND unit_no IN (${unitPlaceholders})`,
        )
        .bind(deptCode, courseCode, ...selectedUnits)
        .first<MarkSplitRow>(),
    ]);

    const bloomTotals: Record<string, number> = { L1: 0, L2: 0, L3: 0, L4: 0, L5: 0, L6: 0 };
    const coTotals: Record<string, number> = {};
    let filteredQuestions = 0;
    let filteredMarks = 0;

    const parsedNodes = nodesRes.results.map((n) => {
      const bloom_counts = safeJsonParse<Record<string, number>>(n.bloom_counts_json, {});
      const co_counts = safeJsonParse<Record<string, number>>(n.co_counts_json, {});
      const years_asked = safeJsonParse<number[]>(n.years_asked_json, []);

      if (n.level === "unit") {
        filteredQuestions += n.question_count;
        filteredMarks += n.total_marks;
        for (const [k, v] of Object.entries(bloom_counts)) {
          bloomTotals[k] = (bloomTotals[k] ?? 0) + v;
        }
        for (const [k, v] of Object.entries(co_counts)) {
          coTotals[k] = (coTotals[k] ?? 0) + v;
        }
      }

      return {
        node_id: n.node_id,
        parent_id: n.parent_id,
        level: n.level,
        unit_no: n.unit_no,
        sort_order: n.sort_order,
        title: n.title,
        question_count: n.question_count,
        distinct_papers_count: n.distinct_papers_count,
        total_marks: n.total_marks,
        bloom_counts,
        co_counts,
        years_asked,
        high_yield_score: n.high_yield_score,
      };
    });

    const byParent = new Map<string, typeof parsedNodes>();
    for (const nd of parsedNodes) {
      if (nd.parent_id) {
        const arr = byParent.get(nd.parent_id) ?? [];
        arr.push(nd);
        byParent.set(nd.parent_id, arr);
      }
    }

    const unitsTree = parsedNodes
      .filter((n) => n.level === "unit")
      .map((u) => ({
        ...u,
        main_topics: (byParent.get(u.node_id) ?? []).map((mt) => ({
          ...mt,
          sub_topics: (byParent.get(mt.node_id) ?? []).map((st) => ({
            ...st,
            leaf_topics: byParent.get(st.node_id) ?? [],
          })),
        })),
      }));

    // Return ALL covered leaf topics (no 20-item cap!)
    const nodeById = new Map(parsedNodes.map((n) => [n.node_id, n]));
    const allHighYield = parsedNodes
      .filter((n) => n.level === "leaf_topic" && n.question_count > 0)
      .sort((a, b) => b.high_yield_score - a.high_yield_score || b.question_count - a.question_count)
      .map((lf) => {
        const sub = lf.parent_id ? nodeById.get(lf.parent_id) : undefined;
        const main = sub?.parent_id ? nodeById.get(sub.parent_id) : undefined;
        return {
          ...lf,
          sub_topic: sub?.title ?? null,
          main_topic: main?.title ?? null,
        };
      });

    return jsonOk({
      course: {
        dept_code: course.dept_code,
        dept_name: course.dept_name,
        course_code: course.course_code,
        course_name: course.course_name,
        semester: course.semester,
        strategy_note: course.strategy_note,
        has_cross_dept_sources: Boolean(course.has_cross_dept_sources),
        source_badges: safeJsonParse<string[]>(course.source_badges_json, []),
        papers_used_count: course.papers_used_count,
        leaf_topics_total: course.leaf_topics_total,
        leaf_topics_covered: course.leaf_topics_covered,
      },
      selected_units: selectedUnits,
      unit_breakdown: allUnitsRes.results,
      filtered_stats: {
        question_count: filteredQuestions,
        total_marks: filteredMarks,
        short_count: markSplit?.short_count ?? 0,
        long_count: markSplit?.long_count ?? 0,
        bloom_counts: bloomTotals,
        co_counts: coTotals,
      },
      course_outcomes: coRes.results,
      papers_used: papersRes.results.map((p) => ({
        ...p,
        is_cross_dept: Boolean(p.is_cross_dept),
        is_partial_paper: Boolean(p.is_partial_paper),
      })),
      high_yield_topics: allHighYield,
      units: unitsTree,
    });
  } catch (err) {
    console.error(JSON.stringify({ event: "topics_course_detail_error", error: String(err) }));
    return jsonError("Failed to fetch course topics", 500);
  }
}
