export default function ApiHomePage() {
  const endpoints = [
    ["GET /api/health", "Database health and aggregate row counts"],
    ["GET /api/library/browse", "Browse 19 departments, 47 collections, 1,026 courses, 2,640 PDFs"],
    ["GET /api/library/search", "Scoped FTS5 + BM25 search (?q=&communityId=&collectionId=&year=)"],
    ["GET /api/topics/courses", "List CSE & AIML 2nd Year courses (?dept=CSE|AIML&semester=3|4)"],
    ["GET /api/topics/courses/:code", "Course syllabus tree, high-yield topics, Bloom's & COs (?dept=CSE|AIML&units=1,2)"],
    ["GET /api/topics/courses/:code/questions", "Course questions filtered by units, marksType (short|long), BL, CO"],
    ["GET /api/topics/nodes/:nodeId", "Topic drilldown questions with PDF links"],
    ["GET /api/topics/search", "FTS5 search across 2,690 syllabus-mapped questions (?q=&dept=CSE|AIML)"],
  ];

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 p-6 sm:p-12">
      <div className="max-w-3xl mx-auto space-y-6 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-xs">
        <div className="space-y-1">
          <div className="inline-block text-xs font-semibold px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
            Cloudflare Workers + D1 Edge API
          </div>
          <h1 className="text-2xl font-bold tracking-tight pt-2">AcadEase API</h1>
          <p className="text-sm text-slate-600">
            Backend service powering the AcadEase Question Paper Library and Key Topics Revision
            Studio.
          </p>
        </div>

        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
          {endpoints.map(([route, desc]) => (
            <div key={route} className="p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-1">
              <code className="text-xs font-mono font-semibold text-indigo-700">{route}</code>
              <span className="text-xs text-slate-600">{desc}</span>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
