# AI chatbot: provider choice and privacy

## What exists
Role-aware chatbots (student, supervisor, coordinator) answer from **authorised database context** with a deterministic generator that works
offline. An optional OpenAI-compatible LLM can add general guidance.

## Free-tier provider (recommended): Google Gemini via its OpenAI-compatible endpoint
```
CHATBOT_LLM_PROVIDER=openai_compatible
CHATBOT_LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/chat/completions
CHATBOT_LLM_API_KEY=<free key from Google AI Studio>
CHATBOT_LLM_MODEL=gemini-2.0-flash
CHATBOT_LLM_SHARE_CONTEXT=false
```
**Unverified:** the build environment has no internet, so the endpoint, model name, free quota and rate limits could not be checked.
Free tiers change and have per-minute/per-day limits; check Google's current pricing/limits page. Other free options that speak the same
protocol (e.g. a local Ollama server: `http://localhost:11434/v1/chat/completions`, no key) work through the same settings.

## Behaviour and safeguards
* **No private records leave the server by default** (`CHATBOT_LLM_SHARE_CONTEXT=false`): the LLM receives only the typed question and adds a
  clearly labelled "General guidance (AI)" paragraph; facts about students/placements come from the local database part of the reply.
  Free tiers may log or learn from prompts, so enable sharing only with university approval.
* HTTP 429 puts the LLM on hold (honours `Retry-After`, default 60 s, max 15 min) and the local answer is returned, so the chatbot degrades instead of failing.
* Failures are logged by status/exception type only, never with prompts or keys; the key is read from the environment only.
* Access control is unchanged: the context builder enforces role/assignment checks before any answer is composed.

## Not implemented
Token streaming, "regenerate" and server-side conversation export are not implemented in the backend (a client can resend the last question).
