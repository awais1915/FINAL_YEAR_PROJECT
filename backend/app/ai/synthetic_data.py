"""SYNTHETIC evaluation set. All students/organisations are fictional. Relevance labels were assigned by hand
(2 = strong fit, 1 = plausible fit, anything not listed = 0) from the CV and role text, not from the scoring code.
Limitations: tiny (9 students, 14 roles) and written by the developers, so results are a sanity check, not evidence
of real-world accuracy. Replace/extend with consented real data when available."""

OPPORTUNITIES = [
    {"id": 1, "title": "Backend Python Intern (Sample)", "domain": "Software Engineering", "required_skills": ["Python", "SQL", "REST APIs"], "preferred_skills": ["Docker", "Git"], "description": "Build and test REST endpoints for an internal tool using Python and a relational database."},
    {"id": 2, "title": "Frontend React Intern (Sample)", "domain": "Web Development", "required_skills": ["JavaScript", "React", "HTML", "CSS"], "preferred_skills": ["TypeScript"], "description": "Develop responsive user interfaces and reusable components for a web dashboard."},
    {"id": 3, "title": "Machine Learning Intern (Sample)", "domain": "Artificial Intelligence", "required_skills": ["Python", "Machine Learning"], "preferred_skills": ["NLP", "Data Analysis"], "description": "Train and evaluate classification models on text data and report metrics."},
    {"id": 4, "title": "Data Analyst Intern (Sample)", "domain": "Data Science", "required_skills": ["SQL", "Data Analysis"], "preferred_skills": ["Python"], "description": "Query databases, clean datasets and build dashboards for business reporting."},
    {"id": 5, "title": "Flutter Mobile Intern (Sample)", "domain": "Mobile Development", "required_skills": ["Flutter"], "preferred_skills": ["Android"], "description": "Implement cross-platform mobile screens and connect them to backend services."},
    {"id": 6, "title": "Android Developer Intern (Sample)", "domain": "Mobile Development", "required_skills": ["Android", "Java"], "preferred_skills": [], "description": "Maintain a native Android application and fix reported defects."},
    {"id": 7, "title": "QA Automation Intern (Sample)", "domain": "Quality Assurance", "required_skills": ["Software Testing"], "preferred_skills": ["Python"], "description": "Write test cases and automated browser tests, and report defects."},
    {"id": 8, "title": "Security Operations Intern (Sample)", "domain": "Cybersecurity", "required_skills": ["Cybersecurity", "Networking", "Linux"], "preferred_skills": [], "description": "Monitor alerts, assist with vulnerability scans and document incidents."},
    {"id": 9, "title": "Network Support Intern (Sample)", "domain": "Networking", "required_skills": ["Networking", "Linux"], "preferred_skills": [], "description": "Assist with configuring routers and switches and troubleshooting connectivity."},
    {"id": 10, "title": "DevOps Cloud Intern (Sample)", "domain": "Cloud Computing", "required_skills": ["Docker", "Linux", "AWS"], "preferred_skills": ["Kubernetes"], "description": "Containerise services and maintain deployment pipelines in the cloud."},
    {"id": 11, "title": "UI/UX Design Intern (Sample)", "domain": "UI/UX Design", "required_skills": ["UI/UX"], "preferred_skills": ["HTML", "CSS"], "description": "Create wireframes and prototypes and run simple usability reviews."},
    {"id": 12, "title": "Full-Stack Node Intern (Sample)", "domain": "Web Development", "required_skills": ["JavaScript", "Node.js", "SQL"], "preferred_skills": ["React"], "description": "Work on a JavaScript web application with a Node.js API and a SQL database."},
    {"id": 13, "title": "Computer Vision Intern (Sample)", "domain": "Artificial Intelligence", "required_skills": ["Python", "Deep Learning", "Computer Vision"], "preferred_skills": [], "description": "Train image models and evaluate detection accuracy on labelled images."},
    {"id": 14, "title": "Business Analyst Intern (Sample)", "domain": "Software Engineering", "required_skills": ["Project Management", "Data Analysis"], "preferred_skills": [], "description": "Gather requirements, track tasks and prepare reports for stakeholders."},
]

STUDENTS = {
    "S1": {"skills": ["JavaScript", "React", "HTML", "CSS", "TypeScript", "Git"], "degree": "BS Software Engineering", "projects": ["Portfolio website built with React and TypeScript", "Responsive e-commerce front end with reusable components"], "experience": [], "certifications": []},
    "S2": {"skills": ["Python", "SQL", "REST APIs", "Git", "Docker", "FastAPI"], "degree": "BS Software Engineering", "projects": ["Library management API in FastAPI with PostgreSQL", "Dockerised REST service with unit tests"], "experience": [], "certifications": []},
    "S3": {"skills": ["Python", "Machine Learning", "NLP", "Data Analysis", "SQL"], "degree": "BS Computer Science", "projects": ["Sentiment classifier on tweets using scikit-learn", "Text clustering of news articles"], "experience": [], "certifications": ["Machine Learning (Coursera)"]},
    "S4": {"skills": ["SQL", "Data Analysis", "Python"], "degree": "BS Software Engineering", "projects": ["Sales dashboard from SQL data in Power BI", "Data cleaning with pandas"], "experience": [], "certifications": []},
    "S5": {"skills": ["Flutter", "Android", "Git"], "degree": "BS Software Engineering", "projects": ["Task manager mobile app in Flutter", "Native Android quiz app in Kotlin"], "experience": [], "certifications": []},
    "S6": {"skills": ["Cybersecurity", "Networking", "Linux"], "degree": "BS Cyber Security", "projects": ["Home lab with network scanning and firewall rules", "Vulnerability assessment report using OWASP checklist"], "experience": [], "certifications": ["CCNA coursework"]},
    "S7": {"skills": ["Software Testing", "Python", "Git"], "degree": "BS Software Engineering", "projects": ["Selenium test suite for a web store", "Wrote manual test cases and defect reports"], "experience": [], "certifications": []},
    "S8": {"skills": ["UI/UX", "HTML", "CSS"], "degree": "BS Software Engineering", "projects": ["Mobile banking prototype designed in Figma with usability testing", "Landing page in HTML and CSS"], "experience": [], "certifications": []},
    "S9": {"skills": ["Docker", "Linux", "AWS", "Git"], "degree": "BS Software Engineering", "projects": ["Deployed a web app on AWS with Docker", "Bash scripts for server setup"], "experience": [], "certifications": ["AWS Cloud Practitioner"]},
}

# opportunity_id -> relevance, per student (omitted = 0)
LABELS = {
    "S1": {2: 2, 12: 1, 11: 1},
    "S2": {1: 2, 10: 1, 4: 1},
    "S3": {3: 2, 4: 1, 13: 1, 1: 1},
    "S4": {4: 2, 3: 1, 14: 1},
    "S5": {5: 2, 6: 2},
    "S6": {8: 2, 9: 2, 10: 1},
    "S7": {7: 2, 1: 1},
    "S8": {11: 2, 2: 1},
    "S9": {10: 2, 9: 1, 1: 1},
}
