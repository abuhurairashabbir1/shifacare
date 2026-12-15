# ShifaCare — AI Clinic Booking Assistant

Infinity Hack '26 · Team: _TBD_ · Members: _TBD_

A patient chats in plain language (English or Roman Urdu). An AI agent with **zero write access** checks the real schedule through backend tools and proposes a change. The patient confirms with a **signed, single-use proposal**, the backend saves it, and reception sees the change live.

- **Live demo:** _TBD_
- **Demo video:** _TBD_

## Stack
Next.js (App Router, TypeScript) · Tailwind · Postgres (Neon/Supabase) via Drizzle ORM · `jose` cookie sessions · OpenAI-compatible AI client with a provider chain + key pool (Groq → Gemini → xAI) · Vercel

## Demo logins (password `Demo123!`)
| Email | Role |
|---|---|
| reception@shifacare.example | Reception (admin) |
| bilal@shifacare.example | Patient – Bilal Hassan |
| usama@shifacare.example | Patient – Usama Tariq |
| rabia@shifacare.example | Patient – Rabia Anwar |
| hira@shifacare.example | Patient – Hira Siddiqui |
| nadia@ / kashif@ / amna@shifacare.example | Doctors |

## Setup
Secrets are shared through **Vercel**, never through git. One teammate adds every variable from `.env.example` in
Vercel → Project → Settings → Environment Variables (tick Production, Preview and Development). Then everyone runs:
```bash
npm install
npm i -g vercel
vercel link                    # once: pick the shifacare project
vercel env pull .env.local     # writes the shared secrets locally (gitignored)
npm run db:push                # create tables (incl. the double-booking unique index)
npm run db:seed                # doctors, demo accounts, seed appointments
npm run dev
```

## Environment variables
See `.env.example`. Real values live only in `.env.local` (gitignored) and in Vercel → Project Settings → Environment Variables.
`CLINIC_TODAY` is the single setting for the demo date.

## Features
_TBD_

## Security (OWASP Top 10 for LLM Applications)
_TBD: see SPEC §11_

## Known limitations
_TBD_
