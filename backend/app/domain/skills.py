"""Skill and domain taxonomy shared by CV extraction, opportunity parsing and matching.

Rule-based and transparent: a skill is only reported when the text contains the skill or a listed synonym.
Nothing is inferred (e.g. 'Django' does not imply 'SQL'). Extend TAXONOMY as data, not code paths.
"""
from __future__ import annotations

import re

# canonical skill -> (domain, synonyms). Ambiguous bare tokens (C, R, Go) are deliberately written as phrases.
TAXONOMY: dict[str, tuple[str, list[str]]] = {
    "Python": ("Software Engineering", ["python3"]),
    "Java": ("Software Engineering", ["core java", "java se"]),
    "JavaScript": ("Web Development", ["js", "ecmascript", "es6"]),
    "TypeScript": ("Web Development", ["ts"]),
    "C++": ("Software Engineering", ["cpp"]),
    "C#": ("Software Engineering", ["csharp", "c sharp"]),
    "C": ("Software Engineering", ["c programming", "c language"]),
    "PHP": ("Web Development", ["laravel"]),
    "HTML": ("Web Development", ["html5"]),
    "CSS": ("Web Development", ["css3", "tailwind", "tailwind css", "bootstrap"]),
    "React": ("Web Development", ["reactjs", "react.js", "react js"]),
    "Angular": ("Web Development", ["angularjs"]),
    "Vue": ("Web Development", ["vue.js", "vuejs"]),
    "Node.js": ("Web Development", ["nodejs", "node js", "express.js", "expressjs"]),
    "Django": ("Web Development", []),
    "Flask": ("Web Development", []),
    "FastAPI": ("Web Development", []),
    "Spring Boot": ("Software Engineering", ["springboot"]),
    ".NET": ("Software Engineering", ["dotnet", "asp.net", "asp.net core"]),
    "REST APIs": ("Software Engineering", ["rest api", "restful", "restful api", "restful apis"]),
    "SQL": ("Data Science", ["mysql", "postgresql", "postgres", "sql server", "sqlite", "oracle sql"]),
    "MongoDB": ("Software Engineering", ["nosql"]),
    "Git": ("Software Engineering", ["github", "gitlab", "version control"]),
    "Docker": ("Cloud Computing", ["containerization"]),
    "Kubernetes": ("Cloud Computing", ["k8s"]),
    "AWS": ("Cloud Computing", ["amazon web services"]),
    "Azure": ("Cloud Computing", ["microsoft azure"]),
    "Linux": ("Networking", ["ubuntu", "bash", "shell scripting"]),
    "Machine Learning": ("Artificial Intelligence", ["ml", "scikit-learn", "sklearn", "supervised learning"]),
    "Deep Learning": ("Artificial Intelligence", ["neural network", "neural networks", "tensorflow", "pytorch", "keras"]),
    "NLP": ("Artificial Intelligence", ["natural language processing", "text mining"]),
    "Computer Vision": ("Artificial Intelligence", ["opencv", "image processing"]),
    "Data Analysis": ("Data Science", ["pandas", "numpy", "data analytics", "power bi", "tableau", "excel"]),
    "Data Science": ("Data Science", ["data scientist"]),
    "Flutter": ("Mobile Development", ["dart"]),
    "React Native": ("Mobile Development", []),
    "Android": ("Mobile Development", ["kotlin", "android studio"]),
    "iOS": ("Mobile Development", ["swift", "swiftui"]),
    "UI/UX": ("UI/UX Design", ["figma", "ux design", "ui design", "wireframing", "adobe xd", "user experience"]),
    "Software Testing": ("Quality Assurance", ["qa", "manual testing", "test cases", "unit testing", "selenium", "pytest", "junit",
                                                "test automation", "quality assurance"]),
    "Cybersecurity": ("Cybersecurity", ["information security", "penetration testing", "owasp", "ethical hacking", "network security"]),
    "Networking": ("Networking", ["tcp/ip", "cisco", "ccna", "routing and switching"]),
    "DevOps": ("Cloud Computing", ["ci/cd", "jenkins", "github actions", "terraform"]),
    "Agile": ("Software Engineering", ["scrum", "kanban"]),
    "Project Management": ("Software Engineering", ["jira"]),
}
DOMAINS = sorted({d for d, _ in TAXONOMY.values()})


def _pattern(term: str) -> re.Pattern:
    return re.compile(r"(?<![\w+#.])" + re.escape(term) + r"(?![\w+#]|\.\w)", re.I)


_PATTERNS = {canon: [(_t, _pattern(_t)) for _t in [canon, *syn]] for canon, (_, syn) in TAXONOMY.items()}


def _snippet(text: str, start: int, width: int = 160) -> str:
    a, b = max(0, start - width // 2), min(len(text), start + width // 2)
    return re.sub(r"\s+", " ", text[a:b]).strip()


def extract_skills(text: str) -> list[dict]:
    """Return [{'skill','domain','matched','evidence'}] for skills literally present in text, ordered by taxonomy."""
    found = []
    for canon, pats in _PATTERNS.items():
        for term, pat in pats:
            m = pat.search(text)
            if m:
                found.append({"skill": canon, "domain": TAXONOMY[canon][0], "matched": term,
                              "evidence": _snippet(text, m.start())})
                break
    return found


def normalize_skill(raw: str) -> str | None:
    """Map a user-typed skill to its canonical name, else None (caller keeps it as a free-text skill)."""
    s = raw.strip()
    for canon, pats in _PATTERNS.items():
        if any(p.fullmatch(s) for _, p in pats):
            return canon
    return None


def infer_domains(skills: list[str]) -> list[str]:
    """Domains of skills the student actually has (counted, most frequent first). Not a prediction."""
    counts: dict[str, int] = {}
    for s in skills:
        if s in TAXONOMY:
            counts[TAXONOMY[s][0]] = counts.get(TAXONOMY[s][0], 0) + 1
    return [d for d, _ in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))]
