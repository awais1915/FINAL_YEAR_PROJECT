# 09 – Research References

"Checked" = opened during this research (December 2026). "Standard reference" = well-known source cited from knowledge, not opened in this session; please open once before citing in the final report.

## Datasets
| Source | Link | Status |
|---|---|---|
| Resume–Job Description Fit (Dataset 1) | https://huggingface.co/datasets/cnamuangtoun/resume-job-description-fit | Checked |
| Dataset 1 schema/size API | https://datasets-server.huggingface.co/info?dataset=cnamuangtoun/resume-job-description-fit | Checked |
| Model card reporting Dataset 1 split overlap (~99.8%) | https://huggingface.co/parvez30/careerlens-fit-classifier | Checked (third-party claim) |
| ESCO download page (Dataset 2) | https://esco.ec.europa.eu/en/use-esco/download | Checked |
| ESCO downloadable file structure (v1.2.1, 1,201 digital skills) | https://esco.ec.europa.eu/en/structure-esco-downloadable-datasets | Checked |
| ESCO FAQ (reuse terms, credit line) | https://esco.ec.europa.eu/en/about-esco/faq | Checked |
| Kaggle Resume Dataset (not selected) | https://www.kaggle.com/datasets/snehaanbhawal/resume-dataset | Checked via mirrors/metadata |
| LinkedIn Job Postings, HF mirror (not selected) | https://huggingface.co/datasets/xanderios/linkedin-job-postings | Checked (API statistics) |
| LinkedIn Job Postings 2023–2024, Kaggle original | https://www.kaggle.com/datasets/arshkon/linkedin-job-postings | Page exists; details not readable without login |

## Models
| Model | Link | Status |
|---|---|---|
| BAAI/bge-small-en-v1.5 (selected) | https://huggingface.co/BAAI/bge-small-en-v1.5 | Checked |
| sentence-transformers/all-MiniLM-L6-v2 | https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2 | Checked |
| sentence-transformers/all-mpnet-base-v2 | https://huggingface.co/sentence-transformers/all-mpnet-base-v2 | Checked |

## Official documentation
| Topic | Link | Status |
|---|---|---|
| Sentence-Transformers documentation | https://www.sbert.net/ | Standard reference |
| scikit-learn TfidfVectorizer | https://scikit-learn.org/stable/modules/generated/sklearn.feature_extraction.text.TfidfVectorizer.html | Standard reference |
| Hugging Face `datasets` library | https://huggingface.co/docs/datasets | Standard reference |
| FastAPI | https://fastapi.tiangolo.com/ | Standard reference |

## Papers
| Paper | Link | Status |
|---|---|---|
| Reimers & Gurevych (2019), Sentence-BERT | https://arxiv.org/abs/1908.10084 | Standard reference |
| Xiao et al. (2023), C-Pack: Packaged Resources to Advance General Chinese Embedding (BGE models) | https://arxiv.org/abs/2309.07597 | Standard reference |
| Muennighoff et al. (2022), MTEB: Massive Text Embedding Benchmark | https://arxiv.org/abs/2210.07316 | Standard reference |
| Järvelin & Kekäläinen (2002), Cumulated gain-based evaluation of IR techniques (NDCG) | https://doi.org/10.1145/582415.582418 | Standard reference |
| ResuméAtlas (2024), resume classification at scale | https://arxiv.org/abs/2406.18125 | Checked |

## Project source files read
`backend/app/ai/matching.py`, `embeddings.py`, `evaluation.py`, `synthetic_data.py`, `ml_data.py`, `registry.py`; `backend/app/domain/cv.py`, `skills.py`; `backend/app/routers/ai.py`; `backend/app/core/config.py`; `backend/app/models.py`; `backend/requirements.txt`; `ml/README.md`; `frontend/src/pages/Recommendations.tsx`, `CoordinatorAIMatching.tsx`.

## Facts vs recommendations
- **Verified facts:** dataset sizes, columns and licence fields listed above; model sizes, dimensions, licences, MTEB averages from model cards; what the InternSync code does today.
- **Our recommendations (not yet proven on our data):** choosing bge-small, the 50/30/20 weights, adding ESCO synonyms, training a small ranker.
- **Measured by us:** only the synthetic sanity check in file 06, section 1.
