-- Cloudflare D1 (SQLite + FTS5) Unified Schema
-- Covers:
--   1. College-wide Organized Question Paper Library (migrated from parsed_lib.db)
--   2. CSE & AIML 2nd Year Syllabus-Mapped Key Topics & Revision Engine

DROP TABLE IF EXISTS items_fts;
DROP TABLE IF EXISTS bitstreams;
DROP TABLE IF EXISTS items;
DROP TABLE IF EXISTS collections;
DROP TABLE IF EXISTS communities;

DROP TABLE IF EXISTS questions_fts;
DROP TABLE IF EXISTS questions;
DROP TABLE IF EXISTS parsed_papers;
DROP TABLE IF EXISTS syllabus_nodes;
DROP TABLE IF EXISTS course_outcomes;
DROP TABLE IF EXISTS syllabus_courses;

-- ============================================================
-- 1. ORGANIZED LIBRARY TABLES
-- ============================================================

CREATE TABLE communities (
  id INTEGER PRIMARY KEY,
  code TEXT,
  name TEXT NOT NULL,
  collection_count INTEGER NOT NULL DEFAULT 0,
  item_count INTEGER NOT NULL DEFAULT 0,
  file_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE collections (
  id INTEGER PRIMARY KEY,
  community_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  item_count INTEGER NOT NULL DEFAULT 0,
  file_count INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_collections_comm ON collections(community_id);

CREATE TABLE items (
  id INTEGER PRIMARY KEY,
  community_id INTEGER NOT NULL,
  collection_id INTEGER,
  title TEXT NOT NULL,
  community_name TEXT NOT NULL,
  community_code TEXT,
  collection_name TEXT,
  author_names TEXT NOT NULL DEFAULT '',
  years_json TEXT NOT NULL DEFAULT '[]',
  file_count INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL
);
CREATE INDEX idx_items_comm_col ON items(community_id, collection_id);
CREATE INDEX idx_items_title ON items(title);

CREATE TABLE bitstreams (
  uuid TEXT PRIMARY KEY,
  item_id INTEGER NOT NULL,
  community_id INTEGER NOT NULL,
  collection_id INTEGER,
  filename TEXT,
  size_bytes INTEGER,
  mime_type TEXT,
  author TEXT,
  date_issued TEXT,
  exam_year INTEGER,
  item_num INTEGER,
  download_url TEXT NOT NULL
);
CREATE INDEX idx_bitstreams_item ON bitstreams(item_id);
CREATE INDEX idx_bitstreams_comm_year ON bitstreams(community_id, exam_year);

CREATE VIRTUAL TABLE items_fts USING fts5(
  item_id UNINDEXED,
  community_id UNINDEXED,
  collection_id UNINDEXED,
  title,
  community_name,
  collection_name,
  author_names
);

-- ============================================================
-- 2. KEY TOPICS & REVISION TABLES (CSE & AIML 2ND YEAR)
-- ============================================================

CREATE TABLE syllabus_courses (
  dept_code TEXT NOT NULL DEFAULT 'CSE',
  dept_name TEXT NOT NULL DEFAULT 'Computer Science & Engineering',
  course_code TEXT NOT NULL,
  course_name TEXT NOT NULL,
  semester INTEGER NOT NULL,
  strategy_note TEXT NOT NULL,
  has_cross_dept_sources INTEGER NOT NULL DEFAULT 0,
  source_badges_json TEXT NOT NULL DEFAULT '[]',
  papers_used_count INTEGER NOT NULL DEFAULT 0,
  leaf_topics_total INTEGER NOT NULL DEFAULT 0,
  leaf_topics_covered INTEGER NOT NULL DEFAULT 0,
  question_count INTEGER NOT NULL DEFAULT 0,
  distinct_papers_count INTEGER NOT NULL DEFAULT 0,
  total_marks INTEGER NOT NULL DEFAULT 0,
  bloom_counts_json TEXT NOT NULL DEFAULT '{}',
  co_counts_json TEXT NOT NULL DEFAULT '{}',
  PRIMARY KEY (dept_code, course_code)
);
CREATE INDEX idx_courses_dept ON syllabus_courses(dept_code, semester);

CREATE TABLE course_outcomes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dept_code TEXT NOT NULL DEFAULT 'CSE',
  course_code TEXT NOT NULL,
  co_code TEXT NOT NULL,
  description TEXT NOT NULL
);
CREATE INDEX idx_co_course ON course_outcomes(dept_code, course_code);

CREATE TABLE syllabus_nodes (
  node_id TEXT PRIMARY KEY,
  dept_code TEXT NOT NULL DEFAULT 'CSE',
  course_code TEXT NOT NULL,
  parent_id TEXT,
  level TEXT NOT NULL, -- 'unit' | 'main_topic' | 'sub_topic' | 'leaf_topic'
  unit_no INTEGER NOT NULL,
  sort_order INTEGER NOT NULL,
  title TEXT NOT NULL,
  question_count INTEGER NOT NULL DEFAULT 0,
  distinct_papers_count INTEGER NOT NULL DEFAULT 0,
  total_marks INTEGER NOT NULL DEFAULT 0,
  bloom_counts_json TEXT NOT NULL DEFAULT '{}',
  co_counts_json TEXT NOT NULL DEFAULT '{}',
  years_asked_json TEXT NOT NULL DEFAULT '[]',
  high_yield_score REAL NOT NULL DEFAULT 0
);
CREATE INDEX idx_nodes_course_unit ON syllabus_nodes(dept_code, course_code, unit_no, level, sort_order);
CREATE INDEX idx_nodes_parent ON syllabus_nodes(parent_id, sort_order);
CREATE INDEX idx_nodes_yield ON syllabus_nodes(dept_code, course_code, level, high_yield_score DESC);

CREATE TABLE parsed_papers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  paper_id TEXT NOT NULL,
  dept_code TEXT NOT NULL DEFAULT 'CSE',
  course_code TEXT NOT NULL,
  bitstream_uuid TEXT NOT NULL,
  download_url TEXT NOT NULL,
  paper_code TEXT,
  paper_title TEXT NOT NULL,
  exam_session TEXT,
  exam_year INTEGER,
  source_dept TEXT NOT NULL,
  is_cross_dept INTEGER NOT NULL DEFAULT 0,
  source_label TEXT NOT NULL,
  is_partial_paper INTEGER NOT NULL DEFAULT 0,
  mapped_questions INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_papers_course ON parsed_papers(dept_code, course_code, exam_year DESC);

CREATE TABLE questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question_id TEXT NOT NULL,
  dept_code TEXT NOT NULL DEFAULT 'CSE',
  course_code TEXT NOT NULL,
  node_id TEXT NOT NULL,
  sub_topic_id TEXT NOT NULL,
  main_topic_id TEXT NOT NULL,
  unit_no INTEGER NOT NULL,
  paper_id TEXT NOT NULL,
  bitstream_uuid TEXT NOT NULL,
  download_url TEXT NOT NULL,
  paper_code TEXT,
  paper_title TEXT NOT NULL,
  exam_session TEXT,
  exam_year INTEGER,
  source_dept TEXT NOT NULL,
  is_cross_dept INTEGER NOT NULL DEFAULT 0,
  source_label TEXT NOT NULL,
  q_path TEXT NOT NULL,
  part TEXT,
  paper_unit INTEGER,
  parent_prompt TEXT,
  text TEXT NOT NULL,
  full_prompt TEXT NOT NULL,
  marks INTEGER,
  bloom_level TEXT,
  cos_json TEXT NOT NULL DEFAULT '[]',
  inherited_meta INTEGER NOT NULL DEFAULT 0,
  match_score REAL NOT NULL DEFAULT 0,
  match_confidence TEXT NOT NULL DEFAULT 'high'
);
CREATE INDEX idx_q_node ON questions(node_id);
CREATE INDEX idx_q_sub_topic ON questions(sub_topic_id);
CREATE INDEX idx_q_main_topic ON questions(main_topic_id);
CREATE INDEX idx_q_course_unit ON questions(dept_code, course_code, unit_no);
CREATE INDEX idx_q_bl_co ON questions(dept_code, course_code, bloom_level);

CREATE VIRTUAL TABLE questions_fts USING fts5(
  question_id UNINDEXED,
  dept_code UNINDEXED,
  course_code UNINDEXED,
  node_id UNINDEXED,
  full_prompt,
  paper_title
);
