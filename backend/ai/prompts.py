"""Prompt builders, company/role DNA profiles, and rule-based fallbacks."""

from typing import Any, Optional

# ─── Company DNA Profiles ────────────────────────────────────────────────────

COMPANY_PROFILES: dict[str, dict[str, Any]] = {
    "Google": {
        "culture": "engineering excellence, algorithmic depth, massive scale, open-ended thinking",
        "interview_style": "whiteboard coding with optimal solutions, follow-up probing on complexity",
        "technical_focus": [
            "algorithms & data structures",
            "system design at petabyte scale",
            "distributed systems",
            "optimization & complexity analysis",
            "open-ended engineering problems",
        ],
        "behavioral_focus": [
            "handling ambiguity",
            "cross-functional collaboration",
            "ownership of large systems",
            "innovation mindset",
        ],
        "hr_focus": ["Googleyness & cultural fit", "intellectual curiosity", "collaborative work style"],
        "signature_topics": [
            "graph algorithms",
            "dynamic programming",
            "Bigtable/MapReduce concepts",
            "consistency vs availability",
            "search ranking systems",
        ],
        "difficulty": "Very Hard",
        "avoid": "trivial questions, rote memorization, simple HR without depth",
    },
    "Amazon": {
        "culture": "customer obsession, ownership, bias for action, frugality, deliver results",
        "interview_style": "STAR-format behavioral mixed with technical DSA, leadership principles deeply probed",
        "technical_focus": ["scalable backend systems", "AWS services", "microservices", "CI/CD", "cost-optimized architecture"],
        "behavioral_focus": ["Leadership Principles — Customer Obsession, Ownership, Bias for Action, Dive Deep, Earn Trust"],
        "hr_focus": ["demonstrated ownership", "customer impact", "data-driven decisions"],
        "signature_topics": ["SQS/SNS architecture", "DynamoDB design", "Lambda serverless", "two-pizza team ownership", "working backwards from customer"],
        "difficulty": "Hard",
        "avoid": "vague teamwork answers, generic behavioral responses without specific results",
    },
    "Microsoft": {
        "culture": "growth mindset, collaboration, enterprise-scale impact, inclusive design",
        "interview_style": "practical problem-solving, system design, collaborative discussion, not just memorized answers",
        "technical_focus": ["system design", "API design", "Azure cloud", ".NET/TypeScript", "developer tooling", "accessibility"],
        "behavioral_focus": ["growth mindset", "learning from failure", "cross-team influence", "inclusive collaboration"],
        "hr_focus": ["career motivation", "Microsoft cultural fit", "long-term vision"],
        "signature_topics": ["Azure architecture", "DevOps pipelines", "Windows-scale reliability", "REST API design", "enterprise software patterns"],
        "difficulty": "Hard",
        "avoid": "purely algorithmic puzzles without real-world context",
    },
    "Netflix": {
        "culture": "freedom and responsibility, radical transparency, production reliability, senior bar",
        "interview_style": "deep system design, backend architecture, autonomous decision-making, trade-off discussions",
        "technical_focus": ["distributed systems", "streaming infrastructure", "chaos engineering", "low-latency APIs", "observability & monitoring"],
        "behavioral_focus": ["autonomous decision-making", "trade-off judgment", "handling production incidents", "senior engineering accountability"],
        "hr_focus": ["freedom & responsibility culture fit", "honest self-assessment", "senior-level judgment"],
        "signature_topics": ["Cassandra/Kafka at scale", "Chaos Monkey resilience", "CDN optimization", "A/B testing infrastructure", "microservices reliability"],
        "difficulty": "Very Hard",
        "avoid": "junior-level questions, process-heavy answers, lack of trade-off thinking",
    },
    "Meta": {
        "culture": "move fast, product-centric thinking, data-driven, billions-scale infrastructure",
        "interview_style": "fast-paced coding, product sense questions mixed with technical, data/ML system design",
        "technical_focus": ["React/GraphQL", "ML infrastructure", "ads systems", "feed ranking", "real-time data pipelines"],
        "behavioral_focus": ["speed of execution", "product impact thinking", "data-driven decision making"],
        "hr_focus": ["Meta mission alignment", "product thinking", "impact at scale"],
        "signature_topics": ["News Feed ranking", "PyTorch ML pipelines", "Graph API design", "A/B testing at scale", "Messenger real-time architecture"],
        "difficulty": "Hard",
        "avoid": "slow waterfall process answers, no product context in technical responses",
    },
    "Apple": {
        "culture": "obsessive quality, privacy-first, hardware-software integration, user delight",
        "interview_style": "deep technical expertise, extreme attention to detail, product craft discussions",
        "technical_focus": ["iOS/macOS development", "Swift/SwiftUI", "performance on constrained hardware", "privacy engineering", "Core Data/Metal"],
        "behavioral_focus": ["attention to detail", "polish and quality", "design-engineering intersection"],
        "hr_focus": ["passion for Apple products", "quality over speed", "privacy values"],
        "signature_topics": ["memory optimization on iOS", "SwiftUI performance", "App Store guidelines", "ARKit/Core ML", "accessibility APIs"],
        "difficulty": "Hard",
        "avoid": "generic web answers without mobile context, privacy-ignoring architecture",
    },
    "TCS": {
        "culture": "client delivery, process adherence, broad technology competence, communication",
        "interview_style": "CS fundamentals, aptitude, OOP concepts, straightforward HR, SQL basics",
        "technical_focus": ["OOP concepts", "DBMS fundamentals", "basic algorithms", "SQL queries", "SDLC processes"],
        "behavioral_focus": ["teamwork", "client communication", "adaptability", "time management"],
        "hr_focus": ["career goals", "relocation readiness", "work culture fit", "why TCS"],
        "signature_topics": ["OOP pillars", "normalization forms", "basic sorting/searching", "Java/Python basics", "Agile/Scrum basics"],
        "difficulty": "Beginner-Intermediate",
        "avoid": "advanced system design, complex algorithmic puzzles beyond basic level",
    },
    "Infosys": {
        "culture": "adaptability, continuous learning, collaborative problem-solving, digital transformation",
        "interview_style": "CS fundamentals, certifications discussion, broad tech knowledge, team-fit HR",
        "technical_focus": ["programming fundamentals", "cloud basics", "automation", "DevOps basics", "data structures basics"],
        "behavioral_focus": ["learning agility", "teamwork", "client value", "self-development"],
        "hr_focus": ["career aspirations", "why Infosys", "work-life balance views", "certifications"],
        "signature_topics": ["cloud migration basics", "REST API concepts", "basic design patterns", "Python/Java", "digital transformation"],
        "difficulty": "Beginner-Intermediate",
        "avoid": "hyper-specialized niche topics, overly advanced algorithms",
    },
    "Adobe": {
        "culture": "creativity meets engineering, product quality, cross-disciplinary thinking",
        "interview_style": "product design discussion, technical coding, creative problem-solving",
        "technical_focus": ["frontend engineering", "creative cloud APIs", "performance optimization", "system design"],
        "behavioral_focus": ["creativity in engineering", "design thinking", "product polish"],
        "hr_focus": ["passion for creative tools", "design appreciation", "Adobe product knowledge"],
        "signature_topics": ["PDF rendering optimization", "real-time collaboration systems", "Creative Cloud integration", "React performance", "media processing"],
        "difficulty": "Intermediate-Hard",
        "avoid": "purely abstract CS theory without product context",
    },
    "Flipkart": {
        "culture": "e-commerce at scale, delivery speed, data-driven, frugal innovation",
        "interview_style": "DSA, system design for e-commerce, product thinking, data handling",
        "technical_focus": ["e-commerce system design", "DSA", "Java backend", "search/recommendation systems", "supply chain tech"],
        "behavioral_focus": ["problem ownership", "speed of delivery", "data-driven decisions"],
        "hr_focus": ["startup mindset", "growth motivation", "why Flipkart"],
        "signature_topics": ["search ranking for e-commerce", "flash sale architecture", "inventory management systems", "recommendation engines", "payment gateway design"],
        "difficulty": "Intermediate-Hard",
        "avoid": "generic answers without e-commerce context",
    },
}

# ─── Role Profiles ────────────────────────────────────────────────────────────

ROLE_PROFILES: dict[str, str] = {
    "SDE": "software design, algorithms, data structures, system design, code quality, testing",
    "Frontend Developer": "React/Vue/Angular, CSS, browser performance, accessibility, component architecture, state management",
    "Backend Developer": "API design, databases, distributed systems, caching, message queues, security, scalability",
    "Full Stack Developer": "end-to-end feature ownership, frontend + backend integration, deployment pipelines, database design",
    "AI Engineer": "ML model development, training infrastructure, model optimization, deployment, MLOps, LLMs",
    "Data Engineer": "data pipelines, ETL, warehousing, Spark/Kafka, data quality, orchestration, SQL at scale",
    "DevOps Engineer": "CI/CD pipelines, Kubernetes, infrastructure as code, monitoring, incident response, cloud architecture",
    "System Engineer": "OOP, DBMS, networking basics, SDLC, documentation, testing fundamentals",
}

# ─── Topic Pools for Diversity ────────────────────────────────────────────────

TOPIC_POOLS: dict[str, dict[str, list[str]]] = {
    "technical": {
        "Google": ["graph traversal", "dynamic programming", "trie structures", "system scalability", "consensus algorithms", "cache design", "distributed locks", "API rate limiting", "search indexing", "load balancing"],
        "Amazon": ["DynamoDB modeling", "Lambda architecture", "SQS dead letter queues", "ECS deployment", "API Gateway design", "cost optimization patterns", "S3 event-driven workflows", "blue-green deployment", "SLA design", "circuit breaker pattern"],
        "Microsoft": ["Azure service bus", "REST API versioning", "OAuth2 flows", "SignalR real-time", "entity framework", "microservices patterns", "DevOps pipelines", "accessibility in UI", "SQL optimization", "API gateway patterns"],
        "Netflix": ["Cassandra partition design", "Kafka consumer groups", "chaos engineering scenarios", "CDN cache strategy", "service mesh", "observability stack", "A/B test infrastructure", "video streaming protocols", "global traffic routing", "resilience patterns"],
        "Meta": ["GraphQL schema design", "React reconciliation", "ML feature stores", "ad auction systems", "feed ranking algorithm", "real-time messaging", "data consistency at scale", "PyTorch deployment", "graph neural networks", "event sourcing"],
        "default": ["binary trees", "hash maps", "REST APIs", "SQL joins", "OOP principles", "SOLID design", "HTTP fundamentals", "sorting algorithms", "database indexing", "caching strategies"],
    },
    "behavioral": {
        "Amazon": ["Customer Obsession", "Ownership", "Invent and Simplify", "Are Right, A Lot", "Learn and Be Curious", "Hire and Develop the Best", "Insist on Highest Standards", "Think Big", "Bias for Action", "Frugality", "Earn Trust", "Dive Deep", "Disagree and Commit", "Deliver Results"],
        "Google": ["handling ambiguity", "cross-team collaboration at scale", "project failure and learning", "technical mentorship", "driving innovation", "handling critical feedback", "managing competing priorities", "technical disagreements with senior engineers"],
        "Netflix": ["autonomous decision under uncertainty", "production incident handling", "radical transparency moment", "trade-off judgment calls", "feedback you gave to leadership", "building trust without authority"],
        "default": ["conflict resolution", "handling failure", "leadership moment", "going above and beyond", "learning quickly", "managing competing priorities", "creative problem solving"],
    },
    "hr": {
        "default": ["career background", "company motivation", "team collaboration", "strengths and growth areas", "handling feedback", "long-term goals"],
    },
    "dsa": {
        "Google": ["graph traversal & shortest paths", "dynamic programming", "tries & string algorithms", "trees & segment trees", "sliding window & two pointers", "heaps & greedy optimization"],
        "Amazon": ["arrays & hash maps", "trees & BFS/DFS", "dynamic programming", "heaps & top-k problems", "graph topological sort", "sliding window"],
        "default": ["arrays & hashing", "two pointers & sliding window", "trees & binary search", "graphs & BFS/DFS", "dynamic programming", "heaps & stacks"],
    },
    "system_design": {
        "Google": ["petabyte-scale storage", "global load balancing", "distributed caching", "search indexing pipeline", "consensus & coordination", "rate limiting"],
        "Amazon": ["high-throughput e-commerce checkout", "event-driven order queues", "DynamoDB partitioning", "flash-sale inventory locking", "notification fanout"],
        "Netflix": ["global video streaming CDN", "adaptive bitrate delivery", "chaos resilience & circuit breakers", "multi-region active-active", "telemetry & observability"],
        "default": ["URL shortener & base62", "distributed rate limiter", "notification & message queue", "caching & eviction strategy", "database sharding & replication", "real-time chat architecture"],
    },
    "resume_grill": {
        "default": [
            "project architecture & component boundaries",
            "engineering trade-offs & bottlenecks",
            "hardest bug & root-cause debugging",
            "data modeling & API design decisions",
            "testing, deployment & lessons learned",
        ],
    },
}

# ─── Fallback Questions (company-specific) ───────────────────────────────────

COMPANY_FALLBACKS: dict[str, dict[str, list[str]]] = {
    "Google": {
        "technical": [
            "Design a system to index and search billions of web pages efficiently.",
            "Given a graph of N nodes, find all strongly connected components. Discuss time complexity.",
            "Design a distributed rate limiter that works across 1000 servers.",
            "How would you optimize a search autocomplete system for sub-50ms latency?",
            "Explain the CAP theorem with a real Google-scale example.",
        ],
        "behavioral": [
            "Tell me about a time you solved a problem that seemed impossible at first.",
            "Describe a project where you had to balance speed vs correctness — what did you choose?",
            "Give an example where you challenged an assumption that everyone else accepted.",
            "Tell me about a time you mentored someone and how you measured their progress.",
        ],
        "hr": [
            "What excites you most about working on problems at Google's scale?",
            "How do you stay current with emerging technologies and apply them?",
            "Describe your ideal engineering culture and why Google fits that.",
            "How do you handle working on open-ended problems with no clear right answer?",
        ],
    },
    "Amazon": {
        "technical": [
            "Design Amazon's product recommendation system at 500M users.",
            "How would you architect an SQS-based order processing pipeline with retry logic?",
            "Design a distributed inventory management system for flash sales.",
            "How would you implement DynamoDB single-table design for an e-commerce app?",
            "Design a real-time delivery tracking system at Amazon scale.",
        ],
        "behavioral": [
            "Tell me about a time you took ownership of a failing project. (LP: Ownership)",
            "Describe a situation where you had to deliver results with limited resources. (LP: Frugality)",
            "Give an example of when you dove deep into data to solve a problem. (LP: Dive Deep)",
            "Tell me about a time you disagreed with your manager but still delivered. (LP: Disagree and Commit)",
        ],
        "hr": [
            "Why Amazon specifically — not just any tech company?",
            "How do you embody Customer Obsession in your day-to-day engineering work?",
            "Tell me about a time you raised the bar on a team standard.",
            "How do you handle working in a fast-paced environment with frequent priority changes?",
        ],
    },
    "Netflix": {
        "technical": [
            "Design Netflix's video streaming CDN with global availability.",
            "How would you implement Chaos Monkey — what services would you target first?",
            "Design a recommendation engine that personalizes 200M users' home screens.",
            "How would you architect a microservices system with 99.999% uptime?",
            "Design Netflix's real-time A/B testing infrastructure.",
        ],
        "behavioral": [
            "Tell me about a time you made a major architectural decision autonomously.",
            "Describe a production incident you handled — what was your decision process?",
            "Tell me about a time you gave difficult feedback to a senior colleague.",
            "How do you decide between two valid engineering approaches with real trade-offs?",
        ],
        "hr": [
            "Netflix values freedom and responsibility — give an example of that in your career.",
            "How do you handle situations where there's no clear process to follow?",
            "Describe a time you held yourself accountable publicly for a mistake.",
            "Why do you think you'd thrive in Netflix's high-autonomy environment?",
        ],
    },
    "default": {
        "technical": [
            "Explain the difference between a stack and a queue with a real use case.",
            "What is the time complexity of binary search and when would you use it?",
            "Explain REST vs GraphQL — when would you choose each?",
            "What is database indexing and how does it affect query performance?",
            "Explain microservices architecture vs monolith — trade-offs?",
        ],
        "behavioral": [
            "Tell me about a time you led a team through a difficult project.",
            "Describe a situation where you had to learn something quickly under pressure.",
            "Give an example of a time you failed and what you learned from it.",
            "Tell me about a time you disagreed with your manager — how did you handle it?",
        ],
        "hr": [
            "Tell me about yourself and your professional background.",
            "Why are you interested in this role and company?",
            "Where do you see yourself in 5 years?",
            "What are your greatest technical strengths and areas of improvement?",
        ],
        "dsa": [
            "Given an array of integers and a target, how would you find two elements summing to target in O(n) time, and what edge cases exist?",
            "How would you detect a cycle in a directed vs. an undirected graph? Compare BFS/DFS and Union-Find trade-offs.",
            "Explain how you would design an LRU Cache with O(1) get and put operations.",
            "Walk through solving Longest Increasing Subsequence in O(n log n) time compared to O(n^2) DP.",
            "Given a stream of numbers, how would you maintain the running median efficiently?",
        ],
        "system_design": [
            "Design a distributed URL shortener (like bit.ly) handling 100M daily redirects — cover API, schema, hashing, and caching.",
            "Design a distributed rate limiter supporting per-user and per-IP quotas across multiple API gateway instances.",
            "Design a real-time notification system supporting push, email, and SMS with retries and dead-letter queues.",
            "Design a scalable news feed / timeline service for millions of users with fan-out on write vs. fan-out on read trade-offs.",
            "How would you design a distributed key-value store? Discuss partitioning, consistent hashing, and replication.",
        ],
        "resume_grill": [
            "Pick the most technically challenging project on your resume and walk through its end-to-end architecture and key trade-offs.",
            "Tell me about the hardest bug you encountered in one of your projects — how did you diagnose and fix it?",
            "Why did you choose your primary database or framework in your main project over the alternatives?",
            "If your main project suddenly received 10x more traffic or users, what would break first and how would you fix it?",
            "What part of your resume project would you redesign today if you started over, and why?",
        ],
    },
}


def get_company_profile(company: Optional[str]) -> Optional[dict[str, Any]]:
    if not company:
        return None
    return COMPANY_PROFILES.get(
        company,
        {
            "culture": f"professional engineering excellence at {company}",
            "interview_style": "standard technical and behavioral interviews",
            "technical_focus": ["algorithms", "system design", "coding"],
            "behavioral_focus": ["teamwork", "problem solving", "leadership"],
            "hr_focus": ["career goals", "cultural fit"],
            "signature_topics": ["data structures", "API design", "databases"],
            "difficulty": "Intermediate",
        },
    )


def get_role_context(role: Optional[str]) -> str:
    if not role:
        return "software engineering"
    return ROLE_PROFILES.get(role, f"software engineering with focus on {role} responsibilities")


def get_topic_pool(company: Optional[str], round_type: str) -> list[str]:
    pool = TOPIC_POOLS.get(round_type) or TOPIC_POOLS["technical"]
    return list(pool.get(company or "default", pool.get("default", ["general engineering"])))


def pick_topic(company: Optional[str], round_type: str, question_num: int) -> str:
    topics = get_topic_pool(company, round_type)
    return topics[(question_num - 1) % len(topics)]


def _format_resume_block(resume_context: Optional[dict[str, Any]]) -> str:
    if not resume_context:
        return ""
    parts = []
    if resume_context.get("skills"):
        parts.append(f"Skills: {', '.join(resume_context['skills'][:12])}")
    if resume_context.get("projects"):
        parts.append(f"Projects: {' | '.join(resume_context['projects'][:4])}")
    if resume_context.get("experience"):
        parts.append(f"Experience: {' | '.join(resume_context['experience'][:3])}")
    if resume_context.get("summary"):
        parts.append(f"Summary: {str(resume_context['summary'])[:240]}")
    if not parts:
        return ""
    return (
        "\n\n## Candidate Resume Summary\n"
        + "\n".join(f"- {p}" for p in parts)
        + "\nUse this context to personalize questions to the candidate's real background when relevant."
    )


EXPERIENCE_GUIDANCE: dict[str, str] = {
    "student_intern": (
        "Candidate level: Student / Intern (college learner). Focus on CS fundamentals, data structures, "
        "problem-solving clarity, and college/personal projects. Avoid assuming multi-year production microservices "
        "scale unless a senior company target explicitly asks."
    ),
    "fresher": (
        "Candidate level: Fresher / New Grad (0-1 years experience). Focus on core CS fundamentals, clean code, "
        "foundational system concepts, and academic/personal projects."
    ),
    "mid": (
        "Candidate level: Mid-Level Engineer (1-3+ years experience). Probe practical production engineering, "
        "debugging, API/DB trade-offs, and end-to-end ownership."
    ),
    "senior": (
        "Candidate level: Senior Engineer. Probe deep architectural trade-offs, scalability, reliability, "
        "cross-team leadership, and failure-mode analysis."
    ),
}


def _format_jd_block(
    job_description: Optional[str],
    resume_context: Optional[dict[str, Any]] = None,
) -> str:
    if not job_description:
        return ""
    cleaned = " ".join(str(job_description).split()).strip()
    if not cleaned:
        return ""
    snippet = cleaned[:600] + ("…" if len(cleaned) > 600 else "")
    jd_lower = cleaned.lower()
    known_terms = (
        "python", "java", "javascript", "typescript", "go", "c++", "sql", "postgresql",
        "mysql", "mongodb", "redis", "kafka", "docker", "kubernetes", "aws", "azure",
        "gcp", "react", "next.js", "fastapi", "django", "flask", "node.js", "graphql",
        "rest api", "microservices", "distributed systems", "caching", "ci/cd",
        "pytorch", "tensorflow", "langchain", "system design",
    )
    jd_reqs = [t for t in known_terms if t in jd_lower]
    overlap_line = ""
    if jd_reqs and resume_context:
        res_blob = " ".join([
            *(s.lower() for s in (resume_context.get("skills") or [])),
            " ".join(resume_context.get("projects") or []).lower(),
            " ".join(resume_context.get("experience") or []).lower(),
        ])
        matched = [t for t in jd_reqs if t in res_blob][:6]
        missing = [t for t in jd_reqs if t not in res_blob][:6]
        parts = []
        if matched:
            parts.append(f"Matched skills: {', '.join(matched)}")
        if missing:
            parts.append(f"Potential gaps to probe: {', '.join(missing)}")
        if parts:
            overlap_line = "\n- " + " | ".join(parts)
    elif jd_reqs:
        overlap_line = f"\n- Key JD skills: {', '.join(jd_reqs[:8])}"

    return (
        "\n\n## Target Job Description Requirements\n"
        f"- Summary: {snippet}{overlap_line}\n"
        "Focus questions on the overlap and gaps between the candidate's background and these target JD requirements."
    )


def _format_technical_artifacts(
    code_snapshot: Optional[str] = None,
    code_language: Optional[str] = None,
    diagram_snapshot: Optional[dict[str, Any]] = None,
) -> str:
    """Render candidate code editor or system design whiteboard state compactly for prompts."""
    blocks: list[str] = []
    if code_snapshot and str(code_snapshot).strip():
        lang = (code_language or "python").strip().lower()
        code_trimmed = str(code_snapshot).strip()[:2500]
        blocks.append(f"\n\n### Candidate Code Workspace ({lang})\n```{lang}\n{code_trimmed}\n```")

    if isinstance(diagram_snapshot, dict):
        nodes = diagram_snapshot.get("nodes") or []
        edges = diagram_snapshot.get("edges") or []
        summary = str(diagram_snapshot.get("summary") or "").strip()
        if nodes or edges or summary:
            node_labels = [
                f"{n.get('label', n.get('type', 'Node'))} ({n.get('type', 'component')})"
                for n in nodes[:20]
                if isinstance(n, dict)
            ]
            node_by_id = {
                str(n.get("id")): str(n.get("label", n.get("type", "Node")))
                for n in nodes
                if isinstance(n, dict) and n.get("id")
            }
            edge_labels = [
                f"{node_by_id.get(str(e.get('from')), e.get('from', '?'))} -> "
                f"{node_by_id.get(str(e.get('to')), e.get('to', '?'))}"
                + (f" [{e.get('label')}]" if e.get("label") else "")
                for e in edges[:25]
                if isinstance(e, dict)
            ]
            parts = []
            if node_labels:
                parts.append(f"Components ({len(nodes)}): {', '.join(node_labels)}")
            if edge_labels:
                parts.append(f"Connections ({len(edges)}): {'; '.join(edge_labels)}")
            if summary:
                parts.append(f"Notes: {summary[:400]}")
            blocks.append("\n\n### Candidate Architecture Whiteboard\n" + "\n".join(parts))

    return "".join(blocks)


def _format_story_context(story_context: Optional[list[dict[str, Any]]] = None, round_type: str = "") -> str:
    """Expose prepared STAR story themes softly during behavioral rounds."""
    if round_type != "behavioral" or not story_context:
        return ""
    lines = []
    for item in story_context[:8]:
        if isinstance(item, dict) and item.get("title"):
            comp = item.get("competency") or "General"
            lines.append(f"- [{comp}] {str(item['title'])[:80]}")
    if not lines:
        return ""
    return (
        "\n\n## Candidate STAR Story Competencies Available\n"
        + "\n".join(lines)
        + "\nProbe concrete STAR details (Situation, Task, Action, quantifiable Result) and rotate competencies across turns."
    )


def build_system_prompt(
    company: Optional[str],
    role: Optional[str],
    round_type: str,
    difficulty: Optional[str] = None,
    resume_context: Optional[dict[str, Any]] = None,
    experience_level: str = "fresher",
    job_description: Optional[str] = None,
    story_context: Optional[list[dict[str, Any]]] = None,
) -> str:
    profile = get_company_profile(company)
    role_ctx = get_role_context(role)
    diff = difficulty or (profile["difficulty"] if profile else "Intermediate")
    resume_block = _format_resume_block(resume_context)
    jd_block = _format_jd_block(job_description, resume_context)
    story_block = _format_story_context(story_context, round_type)
    exp_note = EXPERIENCE_GUIDANCE.get(experience_level or "fresher", EXPERIENCE_GUIDANCE["fresher"])
    grill_note = (
        "\n\n## Resume & Project Deep-Dive Focus\n"
        "Anchor questions directly in the candidate's listed projects, architectural choices, bugs/edge cases, "
        "trade-offs, and stated skills. Ask concrete 'why' and 'how' follow-ups."
        if round_type == "resume_grill"
        else ""
    )

    if not profile:
        return (
            f"You are a professional {round_type} interviewer. Ask one clear, focused question.\n"
            f"Role focus: {role_ctx}. Difficulty: {diff}.\n"
            f"{exp_note}{grill_note}{resume_block}{jd_block}{story_block}"
        )

    focus_map = {
        "technical": profile["technical_focus"],
        "behavioral": profile["behavioral_focus"],
        "hr": profile["hr_focus"],
        "dsa": ["algorithms", "data structures", "coding optimization"],
        "system_design": ["distributed systems", "scalability", "architecture trade-offs"],
        "resume_grill": ["project architecture", "technical trade-offs", "debugging & bug postmortems", "applied skills"],
    }
    focus_areas = focus_map.get(round_type, profile["technical_focus"])

    return f"""You are an expert interviewer conducting a {round_type} interview at {company} for a {role or 'SDE'} position.

## {company} Interview DNA
Culture: {profile['culture']}
Interview Style: {profile['interview_style']}
Difficulty Level: {diff}

## Experience Calibration
{exp_note}

## Focus Areas for This Round
{chr(10).join(f'- {f}' for f in focus_areas)}

## Role-Specific Context ({role or 'SDE'})
{role_ctx}

## Signature {company} Topics
{', '.join(profile['signature_topics'])}{grill_note}{resume_block}{jd_block}{story_block}

## Rules
1. Ask exactly ONE focused question — no multiple questions at once
2. Make the question authentically feel like a real {company} interview calibrated to the candidate's experience level
3. For technical: use {company}-specific terminology and context
4. For behavioral: {"reference specific Leadership Principles" if company == "Amazon" else f"frame around {company}'s culture"}
5. Avoid: {profile.get('avoid', 'generic questions')}
6. Difficulty must match: {diff}
7. Do NOT introduce yourself — just ask the question directly"""


_ACTION_INSTRUCTIONS: dict[str, str] = {
    "start": "Start the interview with a strong opening question on this topic.",
    "ask_harder": "The candidate answered strongly. Increase the depth and ask a harder follow-up or edge-case/scale question on the same topic.",
    "ask_easier_or_hint": "The candidate struggled on the previous question. Provide a brief 1-sentence helpful hint or framing, and ask an easier, more foundational question on the same topic.",
    "ask_same": "Continue probing at the current difficulty level with a fresh angle on the current topic.",
    "switch_topic": "Smoothly transition to this new topic and ask a clear question calibrated to the current difficulty level.",
}


def build_question_prompt(
    round_type: str,
    conversation_history: list[dict[str, str]],
    question_num: int,
    company: Optional[str],
    role: Optional[str],
    topic: Optional[str] = None,
    difficulty: str = "medium",
    action: str = "start",
    action_reason: str = "",
    code_snapshot: Optional[str] = None,
    code_language: Optional[str] = None,
    diagram_snapshot: Optional[dict[str, Any]] = None,
    probe_hint: Optional[str] = None,
) -> str:
    chosen_topic = topic or pick_topic(company or "default", round_type, question_num)
    history_text = "\n".join(
        f"{m['role'].title()}: {m['content']}" for m in conversation_history[-6:]
    )
    artifact_block = _format_technical_artifacts(
        code_snapshot=code_snapshot,
        code_language=code_language,
        diagram_snapshot=diagram_snapshot,
    )

    if question_num == 1 or not history_text:
        direct_note = (
            "Be direct — no warm-up pleasantries, just ask the question."
            if company in ["Google", "Netflix"]
            else "You may briefly set context, then ask the question."
        )
        return (
            f"Start the interview with a strong opening {round_type} question.\n"
            f"Topic to focus on: {chosen_topic}\n"
            f"Target difficulty: {difficulty}\n"
            f"{direct_note}"
        )

    directive = _ACTION_INSTRUCTIONS.get(action, _ACTION_INSTRUCTIONS["ask_same"])
    reason_line = f"\nAgent rationale: {action_reason}" if action_reason else ""
    probe_line = f"\nTargeted critic probe: {probe_hint}" if probe_hint else ""
    return f"""Interview so far:
{history_text}{artifact_block}

Ask question #{question_num}.
- Topic: {chosen_topic}
- Target difficulty: {difficulty}
- Instruction: {directive}{reason_line}{probe_line}
- Do not repeat a question already asked above."""


def build_scoring_prompt(
    round_type: str,
    question: str,
    answer: str,
    target_company: Optional[str] = None,
    target_role: Optional[str] = None,
    experience_level: str = "fresher",
    code_snapshot: Optional[str] = None,
    code_language: Optional[str] = None,
    diagram_snapshot: Optional[dict[str, Any]] = None,
) -> str:
    profile = get_company_profile(target_company)
    company_ctx = (
        f"\n\nEvaluate against {target_company} standards: {profile['interview_style']}"
        if profile
        else ""
    )
    lp_note = (
        "\nFor behavioral answers, check if Leadership Principles are explicitly demonstrated with specific results."
        if target_company == "Amazon"
        else ""
    )

    level = experience_level or "fresher"
    if level == "student_intern":
        persona = (
            f"You are a supportive technical interviewer{f' at {target_company}' if target_company else ''} "
            f"evaluating a college student / intern candidate for {target_role or 'an internship / entry-level role'}."
        )
        calibration_note = (
            "\nCalibration: Evaluate logical CS fundamentals, problem-solving clarity, and college/personal project "
            "reasoning fairly. Do NOT penalize for lacking multi-year production microservices scale unless the question explicitly asked for it."
        )
    elif level == "fresher":
        persona = (
            f"You are a technical interviewer{f' at {target_company}' if target_company else ''} "
            f"evaluating a fresher / new-grad candidate for {target_role or 'SDE'}."
        )
        calibration_note = "\nCalibration: Expect solid CS fundamentals, clear reasoning, and practical project depth."
    elif level == "mid":
        persona = (
            f"You are an experienced interviewer at {target_company or 'a tech company'} "
            f"evaluating a mid-level candidate for {target_role or 'SDE'}."
        )
        calibration_note = "\nCalibration: Expect practical production trade-offs, debugging rigor, and ownership."
    else:
        persona = (
            f"You are a senior/staff interviewer at {target_company or 'a top tech company'} "
            f"evaluating a senior candidate for {target_role or 'Senior SDE'}."
        )
        calibration_note = "\nCalibration: Expect deep architectural reasoning, scalability, and failure-mode awareness."

    artifact_block = _format_technical_artifacts(
        code_snapshot=code_snapshot,
        code_language=code_language,
        diagram_snapshot=diagram_snapshot,
    )

    return f"""{persona}

Question: {question}
Candidate's Answer: {answer}{artifact_block}

Round type: {round_type}{calibration_note}{company_ctx}{lp_note}

Score 0-100 and give specific, actionable feedback.
Respond EXACTLY as JSON:
{{"score": <int>, "feedback": "<2-3 sentences>", "strengths": ["<str>", "<str>"], "improvements": ["<str>", "<str>"], "company_fit": "<1 sentence on fit for {target_company or 'this role'}>"}}"""


def fallback_question(
    round_type: str,
    question_num: int,
    target_company: Optional[str] = None,
    topic: Optional[str] = None,
    action: str = "start",
    difficulty: str = "medium",
    resume_context: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    co_fallback = COMPANY_FALLBACKS.get(target_company or "", COMPANY_FALLBACKS["default"])
    questions = co_fallback.get(round_type, co_fallback.get("technical", []))
    if not questions:
        questions = COMPANY_FALLBACKS["default"].get(round_type, ["Tell me about yourself."])

    idx = (max(1, question_num) - 1) % len(questions)
    base_q = questions[idx]

    if topic and topic.startswith("project architecture: "):
        proj_name = topic.split(": ", 1)[1]
        base_q = f"Walk me through the architecture, bottlenecks, and scaling trade-offs in your '{proj_name}' project."
    elif topic and topic.startswith("applied skills: "):
        skills_str = topic.split(": ", 1)[1]
        base_q = f"How have you applied {skills_str} in production or project work, and what trade-offs did you make?"
    elif topic and topic.startswith("experience deep-dive: "):
        anchor = topic.split(": ", 1)[1]
        base_q = f"Tell me about a challenging engineering decision or conflict you navigated during '{anchor}'."

    if action == "ask_easier_or_hint":
        topic_hint = f" on {topic}" if topic else ""
        question_text = (
            f"Hint: break the problem into smaller core components{topic_hint} and walk through one concrete example. "
            f"At a {difficulty} level: {base_q}"
        )
    elif action == "switch_topic" and topic:
        question_text = f"Let's switch focus to {topic}. {base_q}"
    else:
        question_text = base_q

    return {
        "question": question_text,
        "source": "fallback",
        "company": target_company,
        "round": round_type,
    }


def fallback_score(answer: str, round_type: str) -> dict[str, Any]:
    words = answer.lower().split()
    score = 30 + min(len(words) // 5, 30)
    kws = {
        "technical": ["algorithm", "system", "design", "database", "api", "scalable", "complexity"],
        "dsa": ["complexity", "time", "space", "o(n)", "o(log n)", "hash", "tree", "graph", "dp", "edge case"],
        "system_design": ["cache", "shard", "partition", "queue", "load balancer", "latency", "throughput", "consistency", "replication"],
        "resume_grill": ["project", "architecture", "trade-off", "bug", "latency", "scale", "implemented", "built", "learned"],
        "behavioral": ["situation", "action", "result", "led", "improved", "learned", "challenge"],
        "hr": ["team", "growth", "goal", "passionate", "experience", "skills", "motivated"],
    }
    score += sum(3 for kw in kws.get(round_type, kws["hr"]) if kw in answer.lower())
    score = min(score, 90)
    return {
        "score": score,
        "feedback": "Good attempt. Add more specific examples and technical depth.",
        "strengths": ["Addressed the question"],
        "improvements": ["Add concrete examples", "Quantify impact"],
        "source": "fallback",
    }
