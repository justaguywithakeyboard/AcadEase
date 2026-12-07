#!/usr/bin/env python3
"""
Phase 2: Map parsed question papers (data/parsed_papers.json) strictly onto the
CSE and AIML 2nd Year courses and 4-level topic hierarchies in cse_syllabus.json
and aiml_syllabus.json.
Produces data/key_topics.json and data/mapping_report.md.
"""

from __future__ import annotations

import json
import math
import re
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

ROOT = Path("/home/themoonvyy/my-projects/lib")
PARSED_PATH = ROOT / "data" / "parsed_papers.json"
OUT_JSON = ROOT / "data" / "key_topics.json"
OUT_REPORT = ROOT / "data" / "mapping_report.md"

DEPARTMENTS: list[tuple[str, str, str, Path]] = [
    ("CSE", "Computer Science & Engineering", "cse_syllabus.json", ROOT / "cse_syllabus.json"),
    ("AIML", "Artificial Intelligence & Machine Learning", "aiml_syllabus.json", ROOT / "aiml_syllabus.json"),
]

STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "between", "by", "can", "clearly",
    "compare", "concept", "concepts", "consider", "construct", "create", "define",
    "demonstrate", "describe", "design", "detail", "detailed", "develop", "diagram",
    "different", "differentiate", "discuss", "distinguish", "draw", "each", "example",
    "examples", "explain", "features", "find", "following", "for", "form", "from",
    "function", "functions", "give", "given", "how", "identify", "illustrate",
    "implement", "implementation", "importance", "in", "into", "is", "it", "its",
    "java", "list", "mention", "method", "methods", "neat", "need", "note", "of",
    "on", "one", "operations", "or", "outline", "overview", "perform", "problem",
    "problems", "program", "programs", "properties", "purpose", "real", "respect",
    "role", "show", "simple", "solve", "state", "steps", "suitable", "syntax",
    "system", "technique", "techniques", "that", "the", "their", "them", "these",
    "this", "three", "time", "to", "two", "type", "types", "understand", "use",
    "used", "using", "various", "what", "when", "where", "which", "why", "with",
    "write", "introduction", "fundamentals", "basics", "basic", "applications",
    "data", "algorithm", "algorithms", "linear", "equation", "equations", "science",
    "python", "analysis", "number", "value", "values",
}

# Domain acronym & phrase expansions appended to normalized question/topic text
DOMAIN_EXPANSIONS: list[tuple[str, str]] = [
    (r"\bsll\b", "singly linked list"),
    (r"\bdll\b", "doubly linked list"),
    (r"\bcll\b", "circular linked list"),
    (r"\bcdll\b", "circular doubly linked list"),
    (r"\bbst\b", "binary search tree"),
    (r"\bavl\b", "avl tree rotation balance"),
    (r"\bbfs\b", "breadth first search"),
    (r"\bdfs\b", "depth first search"),
    (r"\bmst\b", "minimum spanning tree"),
    (r"\btsp\b", "travelling salesman problem"),
    (r"\bfds?\b", "functional dependency functional dependencies"),
    (r"\b1nf\b", "first normal form"),
    (r"\b2nf\b", "second normal form"),
    (r"\b3nf\b", "third normal form"),
    (r"\bbcnf\b", "boyce codd normal form"),
    (r"\ber\b", "entity relationship"),
    (r"\beer\b", "enhanced entity relationship"),
    (r"\bacid\b", "desirable properties of transactions atomicity consistency isolation durability"),
    (r"\b2pl\b", "two phase locking"),
    (r"\bipc\b", "interprocess communication"),
    (r"\bfcfs\b", "scheduling algorithms first come"),
    (r"\bsjf\b", "scheduling algorithms shortest job"),
    (r"\bsrtf\b", "scheduling algorithms shortest remaining"),
    (r"\blru\b", "page replacement least recently used"),
    (r"\bfifo\b", "fifo page replacement"),
    (r"\bosi\b", "osi model network architecture layers"),
    (r"\btcp/ip\b", "tcp ip protocol suite"),
    (r"\bipv4\b", "internet protocol version 4 ipv4"),
    (r"\budp\b", "user datagram protocol udp"),
    (r"\bhttp\b", "http hypertext transfer"),
    (r"\bftp\b", "ftp file transfer"),
    (r"\bdns\b", "domain name system dns"),
    (r"\bmac\b", "media access control protocol"),
    (r"\bcsma\b", "carrier sense multiple access media access"),
    (r"\barp\b", "address resolution protocol"),
    (r"\bsemaphores?\b", "semaphore synchronization"),
    (r"\bdeadlocks?\b", "deadlock prevention avoidance detection recovery"),
    (r"\bbanker'?s\b", "bankers algorithm deadlock avoidance"),
    (r"\bthrashing\b", "thrashing virtual memory"),
    (r"\bpaging\b", "paging demand paging virtual memory"),
    (r"\bsegmentation\b", "segmentation memory"),
    (r"\bthreads?\b", "threads multithreading concurrency"),
    (r"\bi2c\b", "i2c communication protocol"),
    (r"\bspi\b", "spi serial peripheral"),
    (r"\buart\b", "uart communication"),
    (r"\bmqtt\b", "mqtt application protocol"),
    (r"\bcoap\b", "coap application protocol"),
    (r"\bsensors?\b", "sensors transducers sensing"),
    (r"\bactuators?\b", "actuators"),
    (r"\beigenvalues?\b", "eigenvalues eigenvectors"),
    (r"\beigenvectors?\b", "eigenvalues eigenvectors"),
    (r"\bsvd\b", "singular value decomposition"),
    (r"\bpca\b", "principal component analysis"),
    (r"\bdiagonaliz\w*\b", "diagonalization matrices"),
    (r"\bgram[- ]schmidt\b", "gram schmidt orthogonalization"),
    (r"\bgauss[- ]jordan\b", "gauss jordan gaussian elimination linear systems"),
    (r"\bsystem of (?:linear )?equations\b", "consistent inconsistent systems gaussian elimination"),
    (r"\bstruct\b|\bstructure called\b|\barray of structures\b", "structures"),
    (r"\bheap\b", "fundamental data structures heap"),
    (r"\bmarkov\b", "markov chains stochastic matrix"),
    (r"\bchi[- ]square\b", "chi square test"),
    (r"\bt[- ]test\b", "student t test"),
    (r"\bpoisson\b", "poisson distribution"),
    (r"\bbinomial\b", "binomial distribution"),
    (r"\bnormal distribution\b", "normal distribution"),
    (r"\bexponential distribution\b", "exponential distribution"),
    (r"\bleast squares?\b", "method of least squares curve fitting"),
    (r"\bcorrelation\b", "correlation karl pearson"),
    (r"\bregression\b", "regression line"),
    (r"\bdataframe\b", "dataframe pandas"),
    (r"\bpandas\b", "pandas dataframe"),
    (r"\bgroupby\b", "groupby aggregation"),
    (r"\bmerge\b", "df merge join"),
    (r"\bhistogram\b", "histogram visualization"),
    (r"\bscatter\b", "scatter plot visualization"),
    (r"\bboxplot\b", "box plot visualization"),
    (r"\binfix\b", "infix postfix prefix expression"),
    (r"\bpostfix\b", "infix postfix evaluation"),
    (r"\bprefix\b", "prefix evaluation infix"),
    (r"\bdeque\b", "double ended queue deques"),
    (r"\bdouble ended queue\b", "deques"),
    (r"\bhashing\b", "hashing hash function collision"),
    (r"\badt\b", "abstract data type"),
    (r"\bkruskal\b", "kruskal minimum spanning tree"),
    (r"\bprim'?s\b", "prims algorithm minimum spanning tree"),
    (r"\bdijkstra\b", "dijkstras algorithm shortest path"),
    (r"\bfloyd\b", "floyds algorithm all pairs shortest path"),
    (r"\bwarshall\b", "warshalls algorithm transitive closure"),
    (r"\bknapsack\b", "knapsack problem"),
    (r"\bn[- ]queens?\b", "n queens backtracking"),
    (r"\bhorspool\b", "horspool string matching"),
    (r"\bstrassen\b", "strassens matrix multiplication"),
    (r"\bmerge sort\b", "merge sort divide conquer"),
    (r"\bquick sort\b", "quick sort divide conquer"),
    (r"\bpolymorphism\b", "polymorphism method overriding overloading"),
    (r"\binheritance\b", "inheritance super subclass"),
    (r"\binterface\b", "interface implementing"),
    (r"\bexception\b", "exception handling try catch throw"),
    (r"\bgenerics?\b", "generics generic class method"),
    (r"\bcollections?\b", "collections framework arraylist linkedlist"),
    (r"\benum\w*\b", "enumerations enum"),
    (r"\bautoboxing\b", "autoboxing unboxing wrapper"),
    (r"\bsql\b", "sql retrieval queries constraints views triggers"),
    (r"\bra\b", "relational algebra"),
    (r"\bknn\b|\bk[- ]nearest\b", "k nearest neighbour similarity based learning"),
    (r"\bsvm\b|\bsupport vector\b", "support vector machine"),
    (r"\bdecision trees?\b", "decision tree id3 entropy information gain pruning"),
    (r"\bensemble\b|\bbagging\b|\bboosting\b|\brandom forest\b|\bstacking\b", "ensemble learning random forest boosting bagging"),
    (r"\bnaive bayes\b|\bbayesian\b", "naive bayes theorem bayesian learning"),
    (r"\bk[- ]means\b|\bhierarchical clustering\b|\bdbscan\b", "clustering algorithms centroid k means"),
    (r"\bsupervised\b", "supervised learning regression classification"),
    (r"\bunsupervised\b", "unsupervised learning clustering"),
    (r"\blambda\b", "lambda expressions functional interface"),
    (r"\bjson\b", "json parsing"),
    (r"\bqr\b", "qr decomposition gram schmidt matrix factorization"),
    (r"\blu\b", "lu decomposition matrix factorization"),
    (r"\bquadratic forms?\b", "quadratic forms definite"),
    (r"\btensors?\b", "tensors multilinear algebra"),
]


def expand_text(text: str) -> str:
    low = text.lower()
    extras: list[str] = []
    for pat, repl in DOMAIN_EXPANSIONS:
        if re.search(pat, low):
            extras.append(repl)
    return (low + " " + " ".join(extras)).strip()


def tokenize(text: str) -> list[str]:
    expanded = expand_text(text)
    words = re.findall(r"[a-z0-9]+", expanded)
    out: list[str] = []
    for w in words:
        if len(w) <= 1 or w in STOPWORDS:
            continue
        # Light stemming for plural/verb forms
        if len(w) > 4 and w.endswith("ies"):
            w = w[:-3] + "y"
        elif len(w) > 4 and w.endswith("ing"):
            w = w[:-3]
        elif len(w) > 3 and w.endswith("s") and not w.endswith("ss"):
            w = w[:-1]
        if w not in STOPWORDS:
            out.append(w)
    return out


def bigrams(tokens: list[str]) -> set[str]:
    return {f"{tokens[i]}_{tokens[i+1]}" for i in range(len(tokens) - 1)}


def resolve_source_meta(target_dept: str, paper: dict[str, Any]) -> tuple[bool, str]:
    sdept = paper["source_dept"]
    if sdept == target_dept:
        return False, "CSE • 2nd Year" if sdept == "CSE" else "AIML • 2nd Year"
    if sdept == "CSE":
        return True, "From CSE • 2nd Year"
    if sdept == "AIML":
        return True, "From AIML • 2nd Year"
    return True, paper["source_label"]


def select_papers_for_course(
    dept_code: str, course_code: str, papers: list[dict[str, Any]]
) -> tuple[list[tuple[dict[str, Any], bool]], str]:
    """
    Return list of (paper, is_partial_overlap) for each CSE or AIML 2nd Year syllabus course,
    using actual paper_title (to reject misfiled papers in wrong folders) and pulling
    labeled cross-dept/cross-year fallbacks when a department lacks papers.
    """
    selected: list[tuple[dict[str, Any], bool]] = []

    def title_has(p: dict[str, Any], *terms: str) -> bool:
        t = (p.get("paper_title") or "").lower()
        return any(term in t for term in terms)

    if dept_code == "AIML":
        if course_code == "P25MACS301":  # Probability and Statistics
            for p in papers:
                if p["source_dept"] == "AIML" and title_has(p, "probability and statistics", "probability & statistics"):
                    selected.append((p, False))
                elif p["source_dept"] == "CSE" and title_has(p, "complex analysis, statistics"):
                    selected.append((p, True))
            return selected, "AIML 2nd Year (Probability & Statistics) + CSE 2nd Year partial overlap (Complex Analysis & Stats)"

        if course_code == "P25CI302":  # Data Structures
            for p in papers:
                if p["source_dept"] == "AIML" and title_has(p, "data structure") and p["question_count"] > 0:
                    selected.append((p, False))
            return selected, "AIML 2nd Year direct match"

        if course_code == "P25CI303":  # AI Augmented OOP's using Java
            for p in papers:
                if p["source_dept"] in {"CSE", "FY"} and title_has(p, "java") and p["question_count"] > 0:
                    selected.append((p, False))
            return selected, "Cross-dept/year fallback: CSE 2nd Year + First Year (OOP with Java)"

        if course_code == "P25CI304":  # Operating Systems
            for p in papers:
                if p["source_dept"] in {"AIML", "FY"} and title_has(p, "operating system") and p["question_count"] > 0:
                    selected.append((p, False))
            return selected, "AIML 2nd Year direct match + First Year (Operating System)"

        if course_code == "P25CI305":  # Exploratory Data Analysis
            for p in papers:
                if p["source_dept"] == "AIML" and title_has(
                    p, "python programming for data science", "python programming for machine learning"
                ):
                    selected.append((p, True))
            return selected, "AIML 2nd Year partial overlap (Python for Data Science & Python for ML)"

        if course_code == "P25MACS401":  # Advanced Linear Algebra
            for p in papers:
                if p["source_dept"] == "AIML" and title_has(p, "linear algebra"):
                    selected.append((p, False))
                elif p["source_dept"] == "FY" and title_has(p, "linear algebra"):
                    selected.append((p, True))
            return selected, "AIML 2nd Year (Linear Algebra) + First Year partial overlap"

        if course_code == "P25CI402":  # Database Management System
            for p in papers:
                if p["source_dept"] in {"AIML", "CSE"} and title_has(p, "database management") and p["question_count"] > 0:
                    selected.append((p, False))
            return selected, "AIML 2nd Year + CSE 2nd Year (Database Management System)"

        if course_code == "P25CI403":  # Design and Analysis of Algorithms
            for p in papers:
                if (
                    p["source_dept"] in {"AIML", "CSE"}
                    and title_has(p, "design of algorithms", "analysis of algorithms")
                    and p["question_count"] > 0
                ):
                    selected.append((p, False))
            return selected, "AIML 2nd Year + CSE 2nd Year (DAA / ADA)"

        if course_code == "P25CI404":  # Machine Learning
            for p in papers:
                if p["source_dept"] == "AIML" and title_has(p, "artificial intelligence"):
                    selected.append((p, True))
            return selected, "AIML 2nd Year partial overlap (ML topics from Artificial Intelligence papers)"

        if course_code == "P25CI405":  # IOS App Development with Swift
            return [], "No matching previous-year papers in repository (new P25 AIML course)"

        return selected, "No sources"

    if course_code == "P25CS302":  # Data Structures (18 CSE papers!)
        for p in papers:
            if p["source_dept"] == "CSE" and title_has(p, "data structure") and p["question_count"] > 0:
                selected.append((p, False))
        return selected, "CSE 2nd Year direct match"

    if course_code == "P25CS303":  # OOP with Java (11 CSE papers!)
        for p in papers:
            if p["source_dept"] == "CSE" and title_has(p, "java") and p["question_count"] > 0:
                selected.append((p, False))
        return selected, "CSE 2nd Year direct match"

    if course_code == "P25CS402":  # DBMS (11 CSE papers, incl. P18CS46 found in AVR folder, excl. TOC/AVR!)
        for p in papers:
            if p["source_dept"] == "CSE" and title_has(p, "database management") and p["question_count"] > 0:
                selected.append((p, False))
        return selected, "CSE 2nd Year direct match (filtered misfiled non-DBMS papers)"

    if course_code == "P25CS403":  # DAA (8 CSE papers)
        for p in papers:
            if p["source_dept"] == "CSE" and title_has(p, "design of algorithms", "analysis of algorithms") and p["question_count"] > 0:
                selected.append((p, False))
        return selected, "CSE 2nd Year direct match (merged ADA + DAA)"

    if course_code == "P25MA301C":  # Statistics and Probability
        for p in papers:
            if p["source_dept"] == "AIML" and title_has(p, "probability and statistics", "probability & statistics"):
                selected.append((p, False))
            elif title_has(p, "complex analysis, statistics"):
                # CSE copy preferred over FY copy
                if p["source_dept"] == "CSE":
                    selected.append((p, True))
        return selected, "AIML 2nd Year (Probability & Statistics) + CSE 2nd Year partial overlap (Complex Analysis & Stats)"

    if course_code == "P25CS304":  # Operating System
        for p in papers:
            if p["source_dept"] in {"AIML", "FY"} and title_has(p, "operating system"):
                selected.append((p, False))
        return selected, "Cross-dept/year fallback: AIML 2nd Year + First Year"

    if course_code == "P25CS305":  # Internet of Things
        for p in papers:
            if p["source_dept"] == "FY" and title_has(p, "internet of things"):
                selected.append((p, False))
        return selected, "Cross-year fallback: First Year (Introduction to IoT)"

    if course_code == "P25MA401C":  # Linear Algebra
        for p in papers:
            if p["source_dept"] == "AIML" and title_has(p, "linear algebra"):
                selected.append((p, False))
            elif p["source_dept"] == "FY" and title_has(p, "linear algebra and analysis"):
                selected.append((p, True))  # Analysis topics exist too; threshold filters cleanly
            elif p["source_dept"] == "FY" and title_has(p, "linear algebra"):
                selected.append((p, True))  # Calculus + ODE + Linear Algebra; threshold filters to LA
        return selected, "Cross-dept/year fallback: AIML 2nd Year (Linear Algebra) + First Year partial overlap"

    if course_code == "P25CS404":  # Computer Networks
        for p in papers:
            if p["source_dept"] == "AIML" and title_has(p, "computer networks"):
                selected.append((p, False))
            elif p["source_dept"] == "CSE" and title_has(p, "data communication"):
                selected.append((p, True))
        return selected, "Cross-dept fallback: AIML 2nd Year (Computer Networks) + CSE 2nd Year partial overlap (Data Communication)"

    if course_code == "P25CS405":  # Exploratory Data Analytics
        for p in papers:
            if p["source_dept"] == "AIML" and title_has(p, "python programming for data science"):
                selected.append((p, True))
        return selected, "Cross-dept partial fallback: AIML 2nd Year (Python Programming for Data Science)"

    return selected, "No sources"


def build_course_index(dept_code: str, course: dict[str, Any]) -> tuple[list[dict[str, Any]], dict[str, float]]:
    """Flatten syllabus course into leaf nodes and compute token IDF across all leaf nodes."""
    nodes: list[dict[str, Any]] = []
    df: Counter[str] = Counter()

    for u_str, u_data in sorted(course["units"].items(), key=lambda kv: int(kv[0])):
        u_num = int(u_str)
        for main_topic, sub_map in u_data["main_topic"].items():
            for sub_topic, leaves in sub_map.items():
                for idx, leaf_title in enumerate(leaves, 1):
                    node_id = f"{dept_code}_{course['code']}_U{u_num}_{len(nodes)+1}"
                    leaf_toks = tokenize(leaf_title)
                    sub_toks = tokenize(sub_topic)
                    main_toks = tokenize(main_topic)
                    all_toks = set(leaf_toks) | set(sub_toks) | set(main_toks)
                    for t in all_toks:
                        df[t] += 1
                    nodes.append(
                        {
                            "node_id": node_id,
                            "unit": u_num,
                            "main_topic": main_topic,
                            "sub_topic": sub_topic,
                            "leaf_topic": leaf_title,
                            "leaf_toks": set(leaf_toks),
                            "leaf_bigrams": bigrams(leaf_toks),
                            "sub_toks": set(sub_toks),
                            "main_toks": set(main_toks),
                            "raw_leaf_lower": leaf_title.lower(),
                            "raw_sub_lower": sub_topic.lower(),
                            "raw_main_lower": main_topic.lower(),
                        }
                    )

    n_docs = max(len(nodes), 1)
    idf = {t: math.log(1.0 + n_docs / (1.0 + cnt)) for t, cnt in df.items()}
    return nodes, idf


def score_question_against_node(
    q_text: str,
    q_toks: set[str],
    q_bi: set[str],
    paper_unit: int | None,
    is_partial_paper: bool,
    node: dict[str, Any],
    idf: dict[str, float],
) -> float:
    score = 0.0
    q_low = q_text.lower()

    # Exact substring match on leaf / sub-topic (strong signal when leaf >= 5 chars)
    if len(node["raw_leaf_lower"]) >= 5 and node["raw_leaf_lower"] in q_low:
        score += 6.0
    if len(node["raw_sub_lower"]) >= 6 and node["raw_sub_lower"] in q_low:
        score += 2.5

    # Weighted token overlap across leaf (3.0), sub_topic (1.4), main_topic (0.9)
    for t in q_toks & node["leaf_toks"]:
        score += 3.0 * idf.get(t, 1.0)
    for t in q_toks & node["sub_toks"]:
        score += 1.4 * idf.get(t, 1.0)
    for t in q_toks & node["main_toks"]:
        score += 0.9 * idf.get(t, 1.0)

    # Bigram overlap on leaf tokens
    bi_hits = len(q_bi & node["leaf_bigrams"])
    score += 2.2 * bi_hits

    # Gentle unit consistency tie-breaker for full-course papers
    if not is_partial_paper and paper_unit is not None and score > 0.5:
        if paper_unit == node["unit"]:
            score += 0.8
        elif abs(paper_unit - node["unit"]) == 1:
            score += 0.2

    return score


def empty_rollup() -> dict[str, Any]:
    return {
        "question_count": 0,
        "distinct_papers_count": 0,
        "total_marks": 0,
        "bloom_counts": {f"L{i}": 0 for i in range(1, 7)},
        "co_counts": {},
        "years_asked": [],
        "high_yield_score": 0.0,
    }


def compute_rollup(mapped_qs: list[dict[str, Any]]) -> dict[str, Any]:
    if not mapped_qs:
        return empty_rollup()
    paper_ids = {q["paper_id"] for q in mapped_qs}
    total_marks = sum(q["marks"] or 0 for q in mapped_qs)
    bl_counts = {f"L{i}": 0 for i in range(1, 7)}
    co_counts: Counter[str] = Counter()
    years = sorted({q["exam_year"] for q in mapped_qs if q.get("exam_year")})
    for q in mapped_qs:
        if q.get("bloom_level") in bl_counts:
            bl_counts[q["bloom_level"]] += 1
        for co in q.get("cos") or []:
            co_counts[co] += 1
    # High-yield score prioritizes distinct papers asked, then total questions & marks
    hy = round(len(paper_ids) * 3.0 + len(mapped_qs) * 1.2 + total_marks * 0.15, 2)
    return {
        "question_count": len(mapped_qs),
        "distinct_papers_count": len(paper_ids),
        "total_marks": total_marks,
        "bloom_counts": bl_counts,
        "co_counts": dict(sorted(co_counts.items())),
        "years_asked": years,
        "high_yield_score": hy,
    }


def is_off_syllabus_partial_question(dept_code: str, course_code: str, q_txt: str) -> bool:
    """Reject clear off-syllabus questions in partial-overlap papers (e.g. Calculus/ODE in Linear Algebra)."""
    low = q_txt.lower()
    if course_code in {"P25MA401C", "P25MACS401"}:
        calc_ode_terms = (
            "pedal equation", "radius of curvature", "polar curve", "taylor", "maclaurin",
            "partial derivative", "jacobian", "cauchy", "legendre", "wronskian", "d2y", "dy/dx",
            "l'hospital", "angle between", "asymptote", "evolute", "envelope", "ode",
            "bernoulli", "clairaut", "orthogonal trajector", "runge", "picard", "euler",
            "milne", "simpson", "trapezoidal",
        )
        if any(t in low for t in calc_ode_terms) and not any(la in low for la in ("eigen", "matrix", "matrices", "vector space", "basis", "rank")):
            return True
    if course_code in {"P25MA301C", "P25MACS301"}:
        complex_terms = (
            "analytic function", "cauchy", "harmonic", "bilinear transformation", "conformal",
            "residue", "laurent", "taylor", "contour", "runge", "milne", "picard",
            "simpson", "regula falsi", "newton raphson",
        )
        if any(t in low for t in complex_terms):
            return True
    if course_code in {"P25CS405", "P25CI305"}:
        # In Python for Data Science / ML, only keep Data Science / NumPy / Pandas / Visualization / Stats / EDA / JSON questions
        eda_terms = (
            "pandas", "dataframe", "series", "numpy", "ndarray", "plot", "chart", "histogram",
            "visual", "matplotlib", "seaborn", "merge", "join", "concat", "groupby", "aggregat",
            "missing", "dropna", "fillna", "null", "nan", "duplicat", "csv", "json", "excel",
            "time series", "correlation", "regression", "hypothesis", "mean", "median", "mode",
            "variance", "standard deviation", "quartile", "boxplot", "scatter", "pivot", "eda",
            "exploratory", "data science", "data analytics", "resampl", "matrix", "transpose",
        )
        if not any(t in low for t in eda_terms):
            return True
    if dept_code == "AIML" and course_code == "P25CI404":
        # From AI papers, strictly keep ML / learning / regression / decision tree / ensemble / bayesian / clustering questions
        ml_terms = (
            "machine learning", "supervised", "unsupervised", "reinforcement", "decision tree",
            "entropy", "information gain", "regression", "linear regression", "logistic",
            "classification", "clustering", "k-means", "k-nearest", "knn", "nonparametric",
            "ensemble", "bagging", "boosting", "random forest", "stacking", "bayesian",
            "naive bayes", "markov", "forms of learning", "training set", "overfitting",
            "underfitting", "cross validation", "feature", "dimensionality", "pca", "svm",
            "support vector", "neural network", "perceptron", "bias", "variance",
        )
        if not any(t in low for t in ml_terms):
            return True
    return False


def map_department(
    dept_code: str,
    dept_name: str,
    syllabus_file: str,
    syllabus_path: Path,
    papers: list[dict[str, Any]],
) -> tuple[dict[str, Any], list[str]]:
    syllabus = json.load(syllabus_path.open(encoding="utf-8"))
    courses_out: list[dict[str, Any]] = []
    report_lines: list[str] = [
        f"## {dept_code} — {dept_name} (`{syllabus_file}`)",
        "",
        "| Course Code | Course Name | Sem | Papers Used | Sources | Mapped Questions | Filtered (Off-Syllabus) | Leaf Topics Hit |",
        "| --- | --- | ---: | ---: | --- | ---: | ---: | --- |",
    ]

    for sem_str, sem_data in sorted(syllabus.items(), key=lambda kv: int(kv[0])):
        sem_num = int(sem_str)
        for course_code, course_obj in sem_data["courses"].items():
            selected_papers, strategy_note = select_papers_for_course(dept_code, course_code, papers)
            nodes, idf = build_course_index(dept_code, course_obj)

            node_questions: dict[str, list[dict[str, Any]]] = defaultdict(list)
            unmapped_questions: list[dict[str, Any]] = []
            paper_summaries: list[dict[str, Any]] = []

            for p, is_partial in selected_papers:
                is_cross_dept, source_label = resolve_source_meta(dept_code, p)
                p_mapped = 0
                p_filtered = 0
                for q in p["leaf_questions"]:
                    q_txt = q["full_prompt"]
                    if is_partial and is_off_syllabus_partial_question(dept_code, course_code, q_txt):
                        p_filtered += 1
                        unmapped_questions.append(
                            {
                                "paper_id": p["paper_id"],
                                "paper_code": p["paper_code"],
                                "paper_title": p["paper_title"],
                                "source_label": source_label,
                                "q_path": q["q_path"],
                                "full_prompt": q_txt,
                                "best_score": 0.0,
                                "is_partial_paper": is_partial,
                            }
                        )
                        continue
                    q_toks = set(tokenize(q_txt))
                    q_bi = bigrams(tokenize(q_txt))

                    best_node = None
                    best_score = 0.0
                    for nd in nodes:
                        sc = score_question_against_node(
                            q_txt, q_toks, q_bi, q.get("paper_unit"), is_partial, nd, idf
                        )
                        if sc > best_score:
                            best_score = sc
                            best_node = nd

                    min_threshold = 4.2 if is_partial else 1.2
                    if best_node is None or best_score < min_threshold:
                        p_filtered += 1
                        unmapped_questions.append(
                            {
                                "paper_id": p["paper_id"],
                                "paper_code": p["paper_code"],
                                "paper_title": p["paper_title"],
                                "source_label": source_label,
                                "q_path": q["q_path"],
                                "full_prompt": q_txt,
                                "best_score": round(best_score, 2),
                                "is_partial_paper": is_partial,
                            }
                        )
                        continue

                    confidence = "high" if best_score >= 5.0 else ("medium" if best_score >= 2.5 else "low")
                    q_record = {
                        "question_id": f"{dept_code}_{course_code}_{p['paper_id']}_{q.get('paper_unit') or 'PA'}_{q['q_path']}",
                        "paper_id": p["paper_id"],
                        "bitstream_uuid": p["bitstream_uuid"],
                        "download_url": p["download_url"],
                        "paper_code": p["paper_code"],
                        "paper_title": p["paper_title"],
                        "exam_session": p["exam_session"],
                        "exam_year": p["exam_year"],
                        "source_dept": p["source_dept"],
                        "source_collection": p["source_collection"],
                        "is_cross_dept": is_cross_dept,
                        "source_label": source_label,
                        "is_partial_paper": is_partial,
                        "q_path": q["q_path"],
                        "part": q["part"],
                        "paper_unit": q["paper_unit"],
                        "parent_prompt": q["parent_prompt"],
                        "text": q["text"],
                        "full_prompt": q_txt,
                        "marks": q["marks"],
                        "bloom_level": q["bloom_level"],
                        "cos": q["cos"],
                        "inherited_meta": q["inherited_meta"],
                        "mapped_node_id": best_node["node_id"],
                        "match_score": round(best_score, 2),
                        "match_confidence": confidence,
                    }
                    node_questions[best_node["node_id"]].append(q_record)
                    p_mapped += 1

                paper_summaries.append(
                    {
                        "paper_id": p["paper_id"],
                        "bitstream_uuid": p["bitstream_uuid"],
                        "download_url": p["download_url"],
                        "paper_code": p["paper_code"],
                        "paper_title": p["paper_title"],
                        "exam_session": p["exam_session"],
                        "exam_year": p["exam_year"],
                        "source_dept": p["source_dept"],
                        "is_cross_dept": is_cross_dept,
                        "source_label": source_label,
                        "is_partial_paper": is_partial,
                        "mapped_questions": p_mapped,
                        "filtered_questions": p_filtered,
                    }
                )

            all_course_qs: list[dict[str, Any]] = []
            units_out: list[dict[str, Any]] = []
            leaf_hits = 0
            total_leaves = len(nodes)
            node_lookup = {
                (nd["unit"], nd["main_topic"], nd["sub_topic"], nd["leaf_topic"]): nd["node_id"]
                for nd in nodes
            }

            for u_str, u_data in sorted(course_obj["units"].items(), key=lambda kv: int(kv[0])):
                u_num = int(u_str)
                unit_qs: list[dict[str, Any]] = []
                main_topics_out: list[dict[str, Any]] = []

                for mt_idx, (mt_name, sub_map) in enumerate(u_data["main_topic"].items(), 1):
                    mt_qs: list[dict[str, Any]] = []
                    sub_topics_out: list[dict[str, Any]] = []

                    for st_idx, (st_name, leaves) in enumerate(sub_map.items(), 1):
                        st_qs: list[dict[str, Any]] = []
                        leaves_out: list[dict[str, Any]] = []

                        for leaf_name in leaves:
                            nid = node_lookup[(u_num, mt_name, st_name, leaf_name)]
                            qs = node_questions.get(nid, [])
                            qs_sorted = sorted(
                                qs,
                                key=lambda x: (-(x.get("exam_year") or 0), x["paper_id"], x["q_path"]),
                            )
                            if qs_sorted:
                                leaf_hits += 1
                            st_qs.extend(qs_sorted)
                            leaves_out.append(
                                {
                                    "node_id": nid,
                                    "title": leaf_name,
                                    "level": "leaf_topic",
                                    "unit": u_num,
                                    "stats": compute_rollup(qs_sorted),
                                    "questions": qs_sorted,
                                }
                            )

                        mt_qs.extend(st_qs)
                        sub_topics_out.append(
                            {
                                "node_id": f"{dept_code}_{course_code}_U{u_num}_M{mt_idx}_S{st_idx}",
                                "title": st_name,
                                "level": "sub_topic",
                                "unit": u_num,
                                "stats": compute_rollup(st_qs),
                                "leaf_topics": leaves_out,
                            }
                        )

                    unit_qs.extend(mt_qs)
                    main_topics_out.append(
                        {
                            "node_id": f"{dept_code}_{course_code}_U{u_num}_M{mt_idx}",
                            "title": mt_name,
                            "level": "main_topic",
                            "unit": u_num,
                            "stats": compute_rollup(mt_qs),
                            "sub_topics": sub_topics_out,
                        }
                    )

                all_course_qs.extend(unit_qs)
                units_out.append(
                    {
                        "node_id": f"{dept_code}_{course_code}_U{u_num}",
                        "unit": u_num,
                        "title": f"Unit {u_num}",
                        "stats": compute_rollup(unit_qs),
                        "main_topics": main_topics_out,
                    }
                )

            source_badges = sorted({ps["source_label"] for ps in paper_summaries})
            has_cross = any(ps["is_cross_dept"] for ps in paper_summaries)
            course_stats = compute_rollup(all_course_qs)

            courses_out.append(
                {
                    "dept_code": dept_code,
                    "dept_name": dept_name,
                    "course_code": course_code,
                    "course_name": course_obj["name"],
                    "semester": sem_num,
                    "course_outcomes": course_obj["course_outcomes"],
                    "strategy_note": strategy_note,
                    "has_cross_dept_sources": has_cross,
                    "source_badges": source_badges,
                    "stats": {
                        **course_stats,
                        "papers_used_count": len(paper_summaries),
                        "leaf_topics_total": total_leaves,
                        "leaf_topics_covered": leaf_hits,
                        "filtered_off_syllabus_count": len(unmapped_questions),
                    },
                    "papers_used": paper_summaries,
                    "units": units_out,
                }
            )

            report_lines.append(
                f"| `{course_code}` | {course_obj['name']} | {sem_num} | {len(paper_summaries)} | "
                f"{', '.join(source_badges) or 'None'} | {course_stats['question_count']} | "
                f"{len(unmapped_questions)} | {leaf_hits}/{total_leaves} |"
            )

    report_lines += ["", f"### Top High-Yield Leaf Topics ({dept_code})"]
    for c in courses_out:
        all_leaves = [
            (lf["stats"]["high_yield_score"], lf["stats"]["question_count"], lf["stats"]["distinct_papers_count"], lf["unit"], lf["title"])
            for u in c["units"]
            for mt in u["main_topics"]
            for st in mt["sub_topics"]
            for lf in st["leaf_topics"]
            if lf["stats"]["question_count"] > 0
        ]
        all_leaves.sort(reverse=True)
        report_lines.append(f"\n#### {c['course_code']} — {c['course_name']} (Sem {c['semester']})")
        report_lines.append(f"- Sources: {', '.join(c['source_badges']) or 'None'} ({c['strategy_note']})")
        for hy, qcnt, pcnt, u, title in all_leaves[:5]:
            report_lines.append(f"  - **Unit {u}** · {title} — **{qcnt} qs** across **{pcnt} papers** (score `{hy}`)")

    return {
        "dept_code": dept_code,
        "dept_name": dept_name,
        "year": "2nd Year",
        "syllabus_source": syllabus_file,
        "courses": courses_out,
    }, report_lines


def main() -> None:
    parsed_data = json.load(PARSED_PATH.open(encoding="utf-8"))
    papers = parsed_data["papers"]

    departments_payload: dict[str, Any] = {}
    all_report_lines: list[str] = ["# Phase 2: CSE & AIML Syllabus Mapping Report", ""]

    for dept_code, dept_name, syllabus_file, syllabus_path in DEPARTMENTS:
        dept_payload, dept_report = map_department(dept_code, dept_name, syllabus_file, syllabus_path, papers)
        departments_payload[dept_code] = dept_payload
        all_report_lines.extend(dept_report)
        all_report_lines.append("")

    out_payload = {
        "year": "2nd Year",
        "departments": departments_payload,
    }
    OUT_JSON.write_text(json.dumps(out_payload, indent=2, ensure_ascii=False), encoding="utf-8")
    OUT_REPORT.write_text("\n".join(all_report_lines) + "\n", encoding="utf-8")
    print(f"Wrote {OUT_JSON} ({OUT_JSON.stat().st_size // 1024} KB)")
    print("\n".join(all_report_lines[:35]))


if __name__ == "__main__":
    main()
