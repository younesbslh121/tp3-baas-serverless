# TP 3 — Inscription aux cours (BaaS & Serverless)

Application minimale d'inscription aux cours basée sur **Supabase** (Auth, PostgreSQL + RLS, Database Webhooks et Edge Functions Deno).

## Architecture

`Inscription enregistrée (INSERT) → Database Webhook → Edge Function → Confirmation / Refus ("Cours complet") + E-mail / Logs`

- **BaaS** : Supabase Authentication + PostgreSQL avec Row Level Security (`supabase/schema.sql`)
- **Frontend (PaaS / Statique)** : `public/index.html` servi localement par `scripts/serve-web.mjs`
- **FaaS (Serverless)** : Edge Function Deno `supabase/functions/on-enrollment-created/index.ts`

## Démarrage rapide

1. Copier `.env.example` vers `.env` et renseigner `SUPABASE_URL`, `SUPABASE_ANON_KEY` et les comptes de test.
2. Exécuter `supabase/schema.sql` dans le **SQL Editor** de Supabase.
3. Déployer `supabase/functions/on-enrollment-created/index.ts` (avec *Verify JWT* désactivé pour le webhook) et brancher un **Database Webhook** sur `INSERT` sur `public.enrollments`.
4. Vérifier l'authentification et les règles RLS :
   ```bash
   npm run verify:auth
   npm run verify:rls
   ```
5. Lancer l'interface web :
   ```bash
   npm run web
   ```
