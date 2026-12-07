import { TOPIC_DEPARTMENTS, getDb, handleOptions, jsonError, jsonOk, parseTopicDept, safeJsonParse } from "@/lib/db";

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

interface UnitNodeRow {
  course_code: string;
  unit_no: number;
  title: string;
  question_count: number;
  total_marks: number;
  high_yield_score: number;
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const deptCode = parseTopicDept(url.searchParams.get("dept"), "CSE");
    if (!deptCode) {
      return jsonError("dept must be CSE or AIML");
    }
    const semRaw = url.searchParams.get("semester");
    const semester = semRaw ? Number(semRaw) : null;
    if (semRaw && semester !== 3 && semester !== 4) {
      return jsonError("semester must be 3 or 4");
    }

    const db = getDb();
    const coursesQuery = semester
      ? db
          .prepare(
            "SELECT * FROM syllabus_courses WHERE dept_code = ? AND semester = ? ORDER BY semester ASC, course_code ASC",
          )
          .bind(deptCode, semester)
      : db
          .prepare(
            "SELECT * FROM syllabus_courses WHERE dept_code = ? ORDER BY semester ASC, course_code ASC",
          )
          .bind(deptCode);

    const [coursesRes, unitsRes] = await Promise.all([
      coursesQuery.all<CourseRow>(),
      db
        .prepare(
          "SELECT course_code, unit_no, title, question_count, total_marks, high_yield_score FROM syllabus_nodes WHERE dept_code = ? AND level = 'unit' ORDER BY course_code ASC, unit_no ASC",
        )
        .bind(deptCode)
        .all<UnitNodeRow>(),
    ]);

    const unitsByCourse = new Map<string, UnitNodeRow[]>();
    for (const u of unitsRes.results) {
      const list = unitsByCourse.get(u.course_code) ?? [];
      list.push(u);
      unitsByCourse.set(u.course_code, list);
    }

    return jsonOk({
      dept_code: deptCode,
      department: TOPIC_DEPARTMENTS[deptCode],
      available_departments: Object.entries(TOPIC_DEPARTMENTS).map(([code, name]) => ({
        code,
        name,
      })),
      year: "2nd Year",
      courses: coursesRes.results.map((c) => ({
        dept_code: c.dept_code,
        dept_name: c.dept_name,
        course_code: c.course_code,
        course_name: c.course_name,
        semester: c.semester,
        strategy_note: c.strategy_note,
        has_cross_dept_sources: Boolean(c.has_cross_dept_sources),
        source_badges: safeJsonParse<string[]>(c.source_badges_json, []),
        papers_used_count: c.papers_used_count,
        leaf_topics_total: c.leaf_topics_total,
        leaf_topics_covered: c.leaf_topics_covered,
        question_count: c.question_count,
        distinct_papers_count: c.distinct_papers_count,
        total_marks: c.total_marks,
        bloom_counts: safeJsonParse<Record<string, number>>(c.bloom_counts_json, {}),
        co_counts: safeJsonParse<Record<string, number>>(c.co_counts_json, {}),
        units_summary: unitsByCourse.get(c.course_code) ?? [],
      })),
    });
  } catch (err) {
    console.error(JSON.stringify({ event: "topics_courses_error", error: String(err) }));
    return jsonError("Failed to fetch syllabus courses", 500);
  }
}
