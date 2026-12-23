# LegalEase AI

Intelligent legal document analysis and plain-language interpretation using grounded Retrieval-Augmented Generation (RAG), clause-aware citations, 7-category risk classification, party-wise obligations, chronological vs. relative deadline tracking, and automated 12-section PDF/DOCX/TXT reports.

## Architecture

- **Frontend:** React 19, Vite 8, Tailwind CSS v4 (midnight-navy glassmorphism UI)
- **Backend:** Express + TypeScript (`server.ts`) serving `/api/*` and Vite/static assets on port 3000
- **Database:** SQLite via Node built-in `node:sqlite` (`data/legalease.sqlite`) with parameterized queries and cascading deletion
- **Ingestion & OCR:** `unpdf` (page-level PDF extraction), `mammoth` (DOCX), safe UTF-8/Latin-1 TXT decoding, and Gemini multimodal OCR for scanned PDFs when `GEMINI_API_KEY` is configured
- **RAG & Embeddings:** Clause-aware legal segmentation (PDF preserves real page numbers; DOCX/TXT cite section/clause only and never invent pages), `gemini-embedding-2` dense embeddings (with deterministic 384-dim local semantic hash fallback), hybrid cosine + BM25 retrieval, and in-code citation verification
- **AI Providers:** Default Gemini via `@google/genai` Interactions API (`gemini-helium`, stateless `store: false`, prompt-injection `<document_data>` delimiters). Optional OpenAI adapter via `AI_PROVIDER=openai`
- **Reports:** 12-section generator exporting real PDF (`pdfkit`), editable DOCX (`docx`), and plain TXT

## Environment Variables

Copy `.env.example` to `.env` and configure:

- `AI_PROVIDER` (`gemini` or `openai`, default `gemini`)
- `GEMINI_API_KEY` (required for live AI analysis, grounded Q&A, `gemini-embedding-2`, and scanned-PDF OCR)
- `GEMINI_MODEL` (default `gemini-helium`)
- `GOOGLE_CLOUD_PROJECT`, `GOOGLE_CLOUD_LOCATION`, `GOOGLE_APPLICATION_CREDENTIALS` (optional Vertex AI reference settings)
- `OPENAI_API_KEY`, `OPENAI_MODEL` (optional alternative provider)

## Commands

```bash
npm install
npm test          # Run unit tests (validation, chunking, citations, embeddings, reports)
npm run lint      # TypeScript type-check
npm run build     # Build client (dist/) and server (dist-server/server.mjs)
npm run dev       # Start full-stack dev server on http://localhost:3000
npm start         # Run production server
```

## Deployment Note

Local SQLite storage (`data/legalease.sqlite` and `data/documents/`) is **not persistent** across ephemeral Cloud Run container restarts. Mount a persistent volume (e.g., GCS Fuse / Filestore) at `/app/data` or migrate metadata storage to a managed database for durable multi-instance production deployments.

## AI Ethics & Disclaimer

LegalEase AI provides informational plain-language interpretation only and is **not** a substitute for qualified legal counsel. Document excerpts are sent to the configured external AI provider when live AI analysis, OCR, or grounded Q&A runs.
