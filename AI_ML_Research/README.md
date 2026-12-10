# AI_ML_Research – InternSync AI Component

This folder explains, in simple English, what AI does in InternSync, where our data comes from, which model we chose and how we will test it. It is research only: **no application code, database or existing document was changed.**

## The short version (read this first)

- **Today:** InternSync ranks internships for a student (and students for an internship) with a **hybrid, explainable score**: skill overlap (rules, 50%) + text similarity (30%) + preferences (rules, 20%). Text similarity currently uses **TF-IDF**. The code is ready to use the pretrained model **BAAI/bge-small-en-v1.5** once `sentence-transformers` is installed.
- **No model has been trained or fine-tuned.** Three model slots exist and honestly show "Model Not Connected".
- **Data:** Dataset 1 = Hugging Face `cnamuangtoun/resume-job-description-fit` (8,000 CV–job pairs with No/Potential/Good Fit labels) for evaluation. Dataset 2 = **ESCO** official skills list for skill names and synonyms.
- **Evaluation:** NDCG@5, Precision@5, Recall@5, MRR, response time, with a split by resume to avoid leakage. Only a small synthetic sanity check has been run so far.

## Files

| File | Purpose |
|---|---|
| `01_Project_AI_Analysis.md` | What the code really does today; implemented vs planned; rules vs AI; the problem AI solves |
| `02_Dataset_Research_and_Selection.md` | Datasets compared; the two selected, with verified size, columns, licence and limitations |
| `03_Dataset_Attributes_and_Preprocessing.md` | Keep/remove attribute tables; cleaning steps; how the two sources work together |
| `04_AI_Model_Comparison_and_Selection.md` | TF-IDF vs MiniLM vs bge-small vs MPNet; why bge-small; pretrained vs fine-tuned vs scratch |
| `05_AI_Architecture_and_Workflow.md` | Diagrams, 12-step pipeline, the matching formula, a real example output, libraries, FastAPI integration |
| `06_Training_and_Evaluation_Plan.md` | Sanity check already run; planned experiments; metrics; leakage checklist; timeline |
| `07_AI_Viva_Questions_and_Answers.md` | 16 viva questions with short, technical and example answers |
| `08_Presentation_Script.md` | 4-minute talk + whiteboard drawing |
| `09_Research_References.md` | All links, marked checked / standard reference |
| `10_Continuous_Learning_and_Feedback_Loop.md` | **Proposed** future feature: feedback signals, PostgreSQL tables, periodic offline retraining, evaluation gate, versioning/rollback, risks, viva answer |

## Three sentences to remember

1. "Rules handle what must be exact; the AI part compares meaning; the student always sees why."
2. "We use a pretrained embedding model inside our own matching pipeline; we have not trained a model yet."
3. "The score is a relevance score, not a probability of getting the internship."
