# 07 – AI Viva Questions and Answers

Each answer has: **Say** (short spoken answer) · **Technical** (a bit deeper) · **Example**.

---

### Q1. Why does your project need AI?
**Say:** Students and internships are described in free text with different words. AI helps us match them by meaning, not just by exact words, and explains the match.
**Technical:** We use a hybrid scorer: rule-based skill overlap and preferences, plus semantic similarity from sentence embeddings, combined into a 0–100 relevance score with reasons.
**Example:** A CV says "built REST endpoints in FastAPI"; the internship says "develop backend APIs". Keyword matching sees few shared words; a meaning-based model sees they are about the same work.

### Q2. What exactly does AI do in InternSync?
**Say:** It reads the student's confirmed profile and each internship, measures how close their meaning is, and helps rank internships for students and students for the Coordinator.
**Technical:** Profile text and internship text are turned into vectors by a pretrained embedding model (`BAAI/bge-small-en-v1.5`; TF-IDF is the current fallback). Cosine similarity gives the semantic part (30% by default) of the final score.
**Example:** For "Backend Developer Intern", the student sees score 55, matched Python and SQL, missing REST APIs, and a suggestion to learn it.

### Q3. Why can't you do the same with normal programming?
**Say:** Normal code can only check words we list in advance. It cannot understand meaning, new words or different phrasing.
**Technical:** Our skill dictionary has 45 skills with synonyms. Anything outside it is invisible to rules. Embeddings come from a model trained on huge text, so they capture similarity between words and sentences we never listed.
**Example:** "UI engineer" vs "front-end developer" — no shared keyword, but similar meaning.

### Q4. What happens if you remove AI?
**Say:** The system still works, but matching becomes plain keyword checking and misses good matches written differently.
**Technical:** Without the semantic part the score uses only skill overlap and preferences (the code re-normalises the weights). On our tiny synthetic check, text-only and skills-only were slightly worse than the hybrid, but that set is too small to prove anything; we will measure properly on Dataset 1.
**Example:** A student with strong project experience but a short skills list would be ranked low.

### Q5. Keyword matching vs semantic matching?
**Say:** Keyword matching counts the same words; semantic matching compares meaning.
**Technical:** TF-IDF builds a sparse vector of word weights; two texts are similar only if they share words. Sentence embeddings are dense vectors (384 numbers for bge-small) learned so that sentences with similar meaning are close.
**Example:** In our example, TF-IDF gave only 13% similarity between a very relevant CV and internship, because the wording differed.

### Q6. Where does your training data come from?
**Say:** We are not training a model yet. For evaluation we selected a public resume–job fit dataset from Hugging Face, and the official ESCO skills list for skill names. Later, real consented outcomes from InternSync.
**Technical:** Dataset 1: `cnamuangtoun/resume-job-description-fit` (8,000 labelled pairs, labels No/Potential/Good Fit). Dataset 2: ESCO v1.2.1 skills (synonyms). Our app logs match runs and application outcomes, which can become labels later.
**Example:** A pair (CV, job) labelled "Good Fit" should appear near the top when we rank jobs for that CV.

### Q7. How many datasets and why?
**Say:** Two, each with a different job: one to measure matching, one to clean skill names.
**Technical:** Dataset 1 gives graded labels for ranking metrics; ESCO gives preferred names and synonyms. We do not merge them row by row; ESCO improves the skill extractor that we run on Dataset 1 and on real CVs.
**Example:** ESCO helps treat "Postgres" and "PostgreSQL" as one skill.

### Q8. Which attributes do you select?
**Say:** From the fit dataset: resume text, job text and the label. From ESCO: skill name, synonyms, skill type and ID.
**Technical:** We remove personal details from resume text, create `resume_id`, `job_id`, `relevance` (0/1/2), extracted skills and an `is_tech` flag. ESCO descriptions and other languages are dropped.
**Example:** "Good Fit" → relevance 2.

### Q9. Which model and why?
**Say:** BAAI bge-small-en-v1.5, a small pretrained sentence-embedding model. It is light enough for a normal CPU and scores well on public benchmarks.
**Technical:** 33.4M parameters, 384-dim vectors, 512-token input, MIT licence, MTEB average 62.17 on its model card (all-mpnet-base-v2: 57.78, about 3× larger). It is already wired in our code with TF-IDF fallback. We will confirm the choice against MiniLM and TF-IDF on our evaluation.
**Example:** It can run on the university server without a GPU.

### Q10. Are you training your own model or using a pretrained one?
**Say:** Pretrained. We have not trained or fine-tuned anything yet.
**Technical:** Using pretrained = we only use the model to make embeddings. Fine-tuning = extra training on our pairs (planned only if evaluation shows a need). From scratch = not realistic. A small ranker on our 9 features is planned and would only be connected with recorded metrics.
**Example:** Like using a ready dictionary instead of writing a new language.

### Q11. How will you evaluate?
**Say:** By checking if the truly relevant internships appear at the top, using ranking metrics.
**Technical:** NDCG@5 (main), Precision@5, Recall@5, MRR, plus response time. Split by resume to avoid leakage; tune on validation; test once. Our code already computes P@K, R@K, NDCG@K.
**Example:** If the 2 Good Fit jobs for a CV are ranked 1st and 2nd, NDCG@5 is high.

### Q12. How will AI improve placement for students?
**Say:** Students see the most suitable internships first, understand why, and know which skills to learn.
**Technical:** Explanations list matched/missing required skills and evidence from the student's projects; "Skills to learn next" counts missing skills across eligible matches.
**Example:** The "Skills to learn next" panel can show "React — Completes all required skills for 2 internships."

### Q13. What if the CV lacks the required skills?
**Say:** The internship still appears, with a lower score and a clear list of missing skills. We never hide or invent skills.
**Technical:** Skill score drops; semantic similarity may still find related experience. Eligibility is separate and transparent; a minimum-skills rule can be switched on but is off by default.
**Example:** "You list 1 of 3 required skills — missing SQL, REST APIs."

### Q14. Can AI understand different words with similar meaning?
**Say:** Yes, that is the main reason for the embedding model; rules also handle known synonyms.
**Technical:** The taxonomy maps listed synonyms (ReactJS → React). Embeddings place related phrases close in vector space without listing them.
**Example:** "machine learning engineer" and "ML developer".

### Q15. Limitations?
**Say:** It is decision support, not a decision maker; it depends on the CV quality; and we have not yet measured it on real internship outcomes.
**Technical:** Public data are general jobs, not internships; Dataset 1 has no licence statement and a leaky official split; embeddings truncate long text; weights 50/30/20 are assumptions; currently the app runs TF-IDF until sentence-transformers is installed; English only.
**Example:** A CV with a creative layout may lose some sections in extraction — that is why the student confirms the data.

### Q16. How do you prevent unfair or irrelevant recommendations?
**Say:** We use only job-related information that the student confirmed, show the reasons, and keep humans in control.
**Technical:** Contact details are removed; name, gender, CGPA, photo are not inputs to the matcher; eligibility is separate and visible; ineligible items are listed with reasons, not hidden; the score is labelled "not a probability"; the Coordinator page is decision support only and never applies or allocates; future learned models must pass checksum and recorded-metric checks.
**Example:** Two students with the same skills and projects get the same score, whatever their names.

### Q17. How will your AI system improve itself over time?
**Say:** Today it does not learn by itself. Our plan is periodic offline learning: collect consented feedback (applications, shortlisting, offers, saves, "relevant / not relevant"), retrain a small re-ranker once a month or per placement cycle if there is enough data, and release it only if it beats the current model and the admin approves. Old versions are kept for rollback.
**Technical:** Not online learning (unstable with few users). Labels come from strong actions, not clicks; impressions are logged with position to reduce position bias; time + student-group split; evaluation gate (NDCG@5 gain, no group gets worse); manifest + checksum via the existing model registry. Details in file 10.
**Example:** If Flutter students often get shortlisted for Android internships, the next version ranks those internships higher for similar students — after testing and approval.
