# 08 – AI Component Presentation Script (about 4 minutes)

> Speak slowly. Each block is about 30 seconds.

**1. Problem (30 s)**
"Every semester many students look for 6 to 8 week internships. Internships and CVs are written in free text, with different words for the same skills. The Coordinator cannot read every CV against every internship, and students don't know which internships suit them or which skills they are missing."

**2. Why AI (30 s)**
"Simple keyword matching only sees the same words. If a CV says 'built REST endpoints' and the internship says 'develop backend APIs', keywords miss it. So we use AI to compare meaning. But we keep the rules that should be rules — like the 6 to 8 week check, deadlines and application status — as normal software, not AI."

**3. What exists today (30 s)**
"In our system the student uploads a CV, we extract the text, remove contact details, find skills with a skill dictionary, and the student confirms the details. Our matching engine then gives every internship a score out of 100 with reasons: matched skills, missing skills and evidence from the student's projects. Today the text-similarity part runs on TF-IDF, and the code is ready to use a pretrained embedding model."

**4. Datasets (30 s)**
"For evaluation we selected one public dataset from Hugging Face: 8,000 CV–job pairs labelled No Fit, Potential Fit or Good Fit. We use only three attributes: resume text, job text and the label, after removing personal details. Our second source is ESCO, the official European skills list, to clean skill names and synonyms. These jobs are general jobs, so we use them only to test the method, not as internships."

**5. Model (30 s)**
"We selected BAAI bge-small-en-v1.5, a small pretrained sentence-embedding model: 33 million parameters, runs on a normal CPU, MIT licence. We are not training it — we use it as pretrained. We compared it with TF-IDF, MiniLM and MPNet, and will confirm the choice with our own evaluation."

**6. Pipeline (40 s)**
"The profile and the internship are each turned into a vector. Cosine similarity gives a semantic score. We combine it with the skill-overlap score and the preference score — 50, 30 and 20 percent as starting weights, which we will tune. Eligible internships are ranked first. The UI shows 'Why this match?' with the reasons. If the model is not available, the system automatically falls back to TF-IDF."

**7. Benefits (20 s)**
"Students see the best internships first and what to learn next. The Coordinator sees the best-matched students for an internship. Humans still make every decision."

**8. Evaluation (30 s)**
"We will measure NDCG at 5, Precision at 5, Recall at 5 and response time. We split the data by resume so the same CV is never in both training and testing. So far we only ran a small sanity check on our own synthetic set; real results will be reported after the experiments."

---

## Whiteboard drawing (60 seconds)

Draw 5 boxes left to right:

```
[CV upload] → [Text + skills extraction] → [Student confirms]
                                               │
[Internship (title, description, skills)] ─────┤
                                               ▼
                      [Embedding model → cosine similarity]   (AI)
                      [Skill overlap] [Preferences] [Eligibility]  (rules)
                                               ▼
                              [Score 0–100 + reasons + ranking]
                                               ▼
                                  [Student / Coordinator UI]
```

Say while drawing: "Rules handle what must be exact; the AI part handles meaning; the student always sees why."

## If a teacher asks "Is this really AI?"

"The semantic part uses a pretrained neural language model — that is machine learning. The skill and preference parts are rules, and we say so openly. We chose a hybrid because it is explainable, works on a normal CPU, and does not need a large labelled dataset that we do not have yet."
