# 04 – AI Model Comparison and Selection

## 1. Candidate approaches

1. **TF-IDF + cosine similarity** (scikit-learn) – classical baseline. Already working in InternSync.
2. **all-MiniLM-L6-v2** (sentence-transformers) – very small embedding model.
3. **BAAI/bge-small-en-v1.5** – small embedding model, already the configured default in InternSync (`ai_model = "bge-small"` in `backend/app/core/config.py`).
4. **all-mpnet-base-v2** – larger, older general-purpose embedding model.
5. **Fine-tuned cross-encoder classifiers** (for example BERT/DistilBERT trained on resume–job pairs) – considered, not chosen (see section 4).

## 2. Comparison table (facts from official model cards)

| Criteria | TF-IDF (baseline) | all-MiniLM-L6-v2 | **bge-small-en-v1.5** | all-mpnet-base-v2 |
|---|---|---|---|---|
| Model type | Word-count statistics, no learning of meaning | Pretrained sentence embeddings | Pretrained sentence embeddings | Pretrained sentence embeddings |
| Size | No model file | 22.7M parameters | 33.4M parameters | ~110M parameters |
| Vector size | Vocabulary size (sparse) | 384 | 384 | 768 |
| Max input | No limit | 256 word pieces (longer text is cut) | 512 tokens | 384 word pieces |
| Understands synonyms / meaning | No (only shared words) | Yes | Yes | Yes |
| Published quality | – | Not listed on the BGE card's MTEB table | **MTEB average 62.17** (BGE card) | MTEB average 57.78 (BGE card) |
| Speed (CPU) | Fastest | Very fast | Fast | Slower (about 3× bigger than bge-small) |
| Hardware | Any | Normal laptop CPU | Normal laptop CPU | CPU ok, GPU better |
| Training needed | None | None (pretrained) | None (pretrained) | None (pretrained) |
| Implementation complexity in InternSync | Already done | One setting change | **Already coded; install package** | One setting change |
| Licence | BSD (scikit-learn) | Apache-2.0 | **MIT** | Apache-2.0 |
| Suitability for InternSync | Good fallback, weak on meaning | Good, but truncates long CV text at 256 | **Best balance** | Heavier, lower published score than bge-small |

(MTEB = Massive Text Embedding Benchmark, a public benchmark of many text tasks. These are general scores, **not** our own measurement on CVs.)

## 3. Recommendation: one primary model

**Primary model: `BAAI/bge-small-en-v1.5`, used as a pretrained model (no fine-tuning in the first version), with TF-IDF kept as the automatic fallback.**

Why:
1. **Already integrated:** `backend/app/ai/embeddings.py` loads it with sentence-transformers on CPU, caches internship embeddings, and falls back to TF-IDF if it cannot load. We only need `pip install sentence-transformers` and the model download.
2. **Small and CPU-friendly:** 33.4M parameters; runs on an ordinary laptop/server.
3. **Longer input (512 tokens)** than MiniLM (256), useful for CV text.
4. **Higher published retrieval quality** than all-mpnet-base-v2 on the BGE card, while being about 3× smaller.
5. **MIT licence**, free for academic and commercial use.

Important: this is a recommendation from public facts. **On our data it must be proven** by the evaluation in file 06 (TF-IDF vs MiniLM vs bge-small on Dataset 1). If MiniLM is as good and faster, we switch; the code supports both (`ai_model = "minilm"`).

## 4. Pretrained vs fine-tuned vs from scratch

| Way | What it means | Data needed | For InternSync |
|---|---|---|---|
| **Use a pretrained model** | Download a model that others trained on huge text; just use it to make embeddings. | None to start; a test set to evaluate | **First version (recommended)** |
| **Fine-tune a pretrained model** | Continue training the pretrained model a little on our own pairs so it learns our domain. | Thousands of good labelled pairs, careful split | Later, **only if** evaluation shows a clear gain. Dataset 1 has only ~642 distinct resumes, so the risk of over-fitting is high. |
| **Train from scratch** | Start with random weights and learn language from zero. | Millions/billions of sentences, GPUs | **Not realistic** and not needed |

**We have not trained or fine-tuned any model.** If asked, the correct sentence is: *"We use a pretrained sentence-embedding model inside our own hybrid matching pipeline. Training a small ranker on real outcomes is planned."*

## 5. Why not a big fine-tuned classifier (cross-encoder) now?

- A classifier gives a label for each pair, but must run the full model on **every** student–internship pair; embeddings let us pre-compute internship vectors once and compare quickly.
- Public model cards trained on Dataset 1 report modest results (for example 63.6% accuracy / macro-F1 0.63 for a group-split JobBERT model), and one card warns that its model alone can rate an unrelated resume as a good fit. These are other people's numbers, not ours, but they show the risk.
- Our hybrid score stays **explainable** (matched/missing skills), which is important for students and teachers.

## 6. The optional learned part (planned): "match ranker"

InternSync already has a slot called `match_ranker` and a function `feature_row()` that turns one scored pair into 9 numbers (skill score, semantic score, preference score, missing flags, matched-required ratio, missing-required count…). Plan: train a **small logistic-regression or gradient-boosting model** on these features using Dataset 1 labels (and later real outcomes). It would be shown as a separate "learned score" and only switched on if it beats the hand-set weights on the test split. Status: **planned, not trained**.
