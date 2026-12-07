import { getDb, handleOptions, jsonError, jsonOk } from "@/lib/db";

export function OPTIONS() {
  return handleOptions();
}

export async function GET() {
  try {
    const db = getDb();
    const [comms, items, bitstreams, courses, questions] = await Promise.all([
      db.prepare("SELECT COUNT(*) AS c FROM communities").first<{ c: number }>(),
      db.prepare("SELECT COUNT(*) AS c FROM items").first<{ c: number }>(),
      db.prepare("SELECT COUNT(*) AS c FROM bitstreams").first<{ c: number }>(),
      db.prepare("SELECT COUNT(*) AS c FROM syllabus_courses").first<{ c: number }>(),
      db.prepare("SELECT COUNT(*) AS c FROM questions").first<{ c: number }>(),
    ]);

    return jsonOk(
      {
        ok: true,
        database: "exam-prep-db",
        counts: {
          communities: comms?.c ?? 0,
          items: items?.c ?? 0,
          bitstreams: bitstreams?.c ?? 0,
          syllabusCourses: courses?.c ?? 0,
          questions: questions?.c ?? 0,
        },
      },
      200,
      "no-store",
    );
  } catch (err) {
    console.error(JSON.stringify({ event: "health_error", error: String(err) }));
    return jsonError("Database health check failed", 500);
  }
}
