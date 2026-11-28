# Role-based AI assistants: architecture, provider choice, privacy

## 1. What exists
Three isolated assistants (Student, Supervisor, Coordinator) chosen **only from the verified sign-in role**. One backend service (`backend/app/ai/chatbot/service.py`) powers both the full **AI Assistant** page and the floating widget (same hook `useChatbot`, same renderer).
Not a messaging system: there is no user-to-user chat.

```
browser ──JWT──> /api/chatbot/ask {message, conversation_id?}        (no role, no user id in the body)
  1 rate limit  2 conversation ownership (404 if not yours)
  3 policy.decide_access()   <- pure rules, BEFORE any record is read (injection, SQL, role claims, secrets, writes, other users' records)
  4 context_builder -> role-scoped, permission-filtered DB queries (fresh on every message)
  5 rag.search(role, question) -> passages from official documents the role may read (document + section + page)
  6 provider (ollama | openai_compatible | none)  -> text only; no tools, no SQL, no write path
  7 store reply (owner-only) + audit (reason code only for denials)
```
Tools are the predefined functions in `retrieval.py`/`context_builder.py`; the model never chooses SQL or writes.

## 2. Privacy and isolation (enforced in code, covered by tests)
* Identity and role come from the token; extra fields (`role`, `user_id`, `student_id`) in the request are ignored.
* A student can name only themselves; a supervisor only students **currently assigned** to them; the Coordinator has administrative read scope but **cannot edit marks or any record** (the assistant is read-only for everyone).
* Conversations are owner-only. Other users, including the Coordinator, get 404. No admin read path exists (documented policy: none authorised).
* Denied requests are audited with a reason code (`injection`, `other_student`, `mark_write`, ...) and never store the message text.
* Remote (hosted) providers receive **no database records** unless `CHATBOT_SHARE_CONTEXT=true`; they also do not receive earlier assistant replies (those contain personal data). Local Ollama receives only the caller's permitted context.
* Retrieved document text and user text are treated as data (sanitised; the system prompt says instructions inside them are ignored).
* Replies are rendered by a safe parser to React nodes, never as HTML.

## 3. Policy knowledge (RAG)
`backend/knowledge/`: CUST Internship Policy, Faculty Supervisor Handbook, SRS and three portal guides, with `manifest.json` listing which roles may read each file (students never get handbook/SRS passages). TF-IDF retrieval over page-aware chunks; answers cite document, section and page; an unrelated question returns nothing rather than a guess. Live marks, deadlines and statuses are **never** answered from documents, only from the database.

## 4. Provider selection (honest comparison)
**I could not check current provider documentation in the build environment (no internet).** The table is from general knowledge, may be outdated, and must be verified before you rely on it.
| Option | Cost model | Main limits / risks | Verdict |
|---|---|---|---|
| **Ollama, local open-source model** (e.g. `llama3.2:3b`; `qwen2.5:7b` if you have about 8 GB free RAM) | No per-token fee and no expiry. Not zero cost: it uses your CPU/GPU, RAM and disk | Small models are weaker, slower on CPU (seconds to a minute), and handle a few users at a time; Roman Urdu quality is limited. Check each model's licence (Llama community licence, Gemma terms, Qwen: Apache-2.0 for some sizes only) | **Primary, recommended**: privacy-friendly (data stays on your machine), no quota |
| Hosted free tiers (Google Gemini API, Groq, OpenRouter free models, others) | Free tier, not unlimited | Rate/daily quotas, terms can change or end, free-tier prompts may be logged or used for improvement, availability not guaranteed | Optional via `openai_compatible`; limits must be checked at signup |
| Self-hosted vLLM/llama.cpp server | No API fee | Needs a GPU/server and operations work | Possible for deployment later (same `openai_compatible` settings) |
Nothing here claims any provider is unlimited or permanent.

## 5. Configuration (`backend/.env`)
```
CHATBOT_PROVIDER=ollama            # ollama | openai_compatible | (empty = none)
CHATBOT_MODEL=llama3.2:3b
OLLAMA_BASE_URL=http://localhost:11434
CHATBOT_API_BASE_URL=              # hosted/self-hosted OpenAI-compatible endpoint
CHATBOT_API_KEY=
CHATBOT_SHARE_CONTEXT=false
```
Local setup: install Ollama, run `ollama pull llama3.2:3b`, keep Ollama running. Switching providers needs only these variables.
If the provider is missing, down, out of quota or the model is not installed, the reply starts with a clear warning card (**AI model not connected / unavailable / usage limit reached / not installed**) followed by the database summary and policy excerpts. It is never presented as an AI-written answer, and the rest of the portal is unaffected.

## 6. Verification status
| Item | Status |
|---|---|
| Access policy (the spec's isolation table, injection, SQL, role claims, secrets, mark writes), RAG retrieval and role filtering, provider adapters with fake HTTP (success, 404/model missing, rate limit with Retry-After, auth, timeout, malformed), markdown/card parser (22 assertions, including HTML/`javascript:` links staying inert) | **Executed here: all pass** |
| DB-backed API tests (`tests/test_chatbot_conversations.py`, 14 tests: isolation, ownership, denial audit, provider failure, remote vs local context, citations) | Written, **not executed** (needs PostgreSQL) |
| A real model answering (Ollama or any hosted API) | **NOT tested**: no model, no network here. Implemented code only |
| UI in a browser (drag, minimise, mobile, cards) | **Not run**; type-checked only |
| Fine-tuning | Not done and not needed: RAG + permissioned DB tools + a configurable model |

## 7. Known limitations
Answers are not streamed (typing indicator while waiting). Small local models may ignore the card syntax; the grounded database part is always rendered correctly. Name detection for access control is text-based (registration numbers and names); unusual spellings may be missed, so the final protection is that only the caller's permitted records are ever retrieved.
