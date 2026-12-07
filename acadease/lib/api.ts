export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ||
  "https://acadease-api.myerp.workers.dev";

export type TopicDeptCode = "CSE" | "AIML";

export interface CourseUnitSummary {
  course_code: string;
  unit_no: number;
  title: string;
  question_count: number;
  total_marks: number;
  high_yield_score: number;
}

export interface SyllabusCourseSummary {
  dept_code: TopicDeptCode;
  dept_name: string;
  course_code: string;
  course_name: string;
  semester: number;
  strategy_note: string;
  has_cross_dept_sources: boolean;
  source_badges: string[];
  papers_used_count: number;
  leaf_topics_total: number;
  leaf_topics_covered: number;
  question_count: number;
  distinct_papers_count: number;
  total_marks: number;
  bloom_counts: Record<string, number>;
  co_counts: Record<string, number>;
  units_summary: CourseUnitSummary[];
}

export interface SyllabusNode {
  node_id: string;
  parent_id: string | null;
  level: "unit" | "main_topic" | "sub_topic" | "leaf_topic";
  unit_no: number;
  sort_order: number;
  title: string;
  question_count: number;
  distinct_papers_count: number;
  total_marks: number;
  bloom_counts: Record<string, number>;
  co_counts: Record<string, number>;
  years_asked: number[];
  high_yield_score: number;
  sub_topic?: string | null;
  main_topic?: string | null;
  main_topics?: SyllabusNode[];
  sub_topics?: SyllabusNode[];
  leaf_topics?: SyllabusNode[];
}

export interface PaperUsed {
  paper_id: string;
  bitstream_uuid: string;
  download_url: string;
  paper_code: string | null;
  paper_title: string;
  exam_session: string | null;
  exam_year: number | null;
  source_dept: string;
  is_cross_dept: boolean;
  source_label: string;
  is_partial_paper: boolean;
  mapped_questions: number;
}

export interface CourseDetailResponse {
  course: {
    dept_code: TopicDeptCode;
    dept_name: string;
    course_code: string;
    course_name: string;
    semester: number;
    strategy_note: string;
    has_cross_dept_sources: boolean;
    source_badges: string[];
    papers_used_count: number;
    leaf_topics_total: number;
    leaf_topics_covered: number;
  };
  selected_units: number[];
  unit_breakdown?: CourseUnitSummary[];
  filtered_stats: {
    question_count: number;
    total_marks: number;
    short_count?: number;
    long_count?: number;
    bloom_counts: Record<string, number>;
    co_counts: Record<string, number>;
  };
  course_outcomes: { co_code: string; description: string }[];
  papers_used: PaperUsed[];
  high_yield_topics: SyllabusNode[];
  units: SyllabusNode[];
}

export interface MappedQuestion {
  question_id: string;
  dept_code?: TopicDeptCode;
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
  is_cross_dept: boolean;
  source_label: string;
  q_path: string;
  part: string | null;
  paper_unit: number | null;
  parent_prompt: string | null;
  text: string;
  full_prompt: string;
  marks: number | null;
  bloom_level: string | null;
  cos: string[];
  inherited_meta: boolean;
  match_score: number;
  match_confidence: string;
  topic_title?: string;
}

export interface NodeDrilldownResponse {
  node: SyllabusNode;
  breadcrumbs: { node_id: string; level: string; title: string }[];
  total: number;
  questions: MappedQuestion[];
}

export interface LibraryCommunity {
  id: number;
  code: string | null;
  name: string;
  collection_count: number;
  item_count: number;
  file_count: number;
}

export interface LibraryCollection {
  id: number;
  community_id: number;
  name: string;
  item_count: number;
  file_count: number;
}

export interface LibraryBitstream {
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

export interface LibraryItem {
  id: number;
  community_id: number;
  collection_id: number | null;
  title: string;
  community_name: string;
  community_code: string | null;
  collection_name: string | null;
  author_names: string;
  years: number[];
  file_count: number;
  bitstreams?: LibraryBitstream[];
}

export interface PaperBreakdownResponse {
  paper: PaperUsed;
  total: number;
  questions: MappedQuestion[];
}

export async function apiFetch<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    cache: "no-store",
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`API ${res.status}: ${body}`);
  }
  return res.json() as Promise<T>;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return "PDF";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
