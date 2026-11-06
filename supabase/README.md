# Happy Traveler - Supabase Database Scripts & Structure

This directory contains dedicated, modular SQL files for each feature and section of the Happy Traveler platform and Admin Portal.

---

## 📁 Directory Structure & File Mapping

| File | Purpose / Admin Section | Description |
| :--- | :--- | :--- |
| **`complete_setup.sql`** | **Master All-in-One Setup** | Complete idempotent setup script that executes all tables, indexes, RLS policies, and real sample seeds in a single run. |
| **`tables/01_hotels.sql`** | **Admin: Hotels & Inventory** | Defines `public.hotels` table with all 19 family-specific attributes (kids club, connecting rooms, baby gear, kitchen, laundry, etc.), search indexes, and RLS policies. |
| **`tables/02_users_profiles.sql`** | **Admin: System Settings (Users Management)** | Defines `public.profiles` table, sync triggers with `auth.users`, role-based access control (Admin/Traveler), and RLS policies. |
| **`tables/03_upload_batches.sql`** | **Admin: Data Upload (CSV)** | Defines `public.upload_batches` table to track CSV batch upload history, success/failure counts, timestamps, and audit logs. |
| **`tables/04_search_queries.sql`** | **Admin: Reports & Analytics (Queries)** | Defines `public.search_queries` table to capture live traveler natural language inquiries, extracted filters (budget, destination, kids ages), and query logs. |
| **`tables/05_sample_hotels_seed.sql`** | **Real Data Seed (Orlando Catalog)** | Seeds 10 authentic family resorts in Orlando, FL (Four Seasons, Evermore, Disney Art of Animation, Marriott, etc.) with real verified amenities and 0 fake counts. |
| **`tables/06_analytics_reports.sql`** | **Admin: Reports & Analytics (Views & Trends)** | Real analytics aggregation views (`view_destination_analytics`, `view_top_performing_hotels`) and daily query trend functions. |

---

## 🚀 How to Execute Scripts

### Option A: Automatic via Script (Recommended - Zero Manual Copy/Paste)
The workspace includes an automated runner that connects directly using your access token in `.env.local`:
```bash
# Run any individual file
node scripts/execute-remote-setup.js supabase/tables/06_analytics_reports.sql

# Or run the complete all-in-one setup
node scripts/execute-remote-setup.js supabase/complete_setup.sql
```

### Option B: Manual via Supabase SQL Editor
If you ever want to run a specific snippet in the Supabase Dashboard:
1. Open [Supabase SQL Editor](https://supabase.com/dashboard/project/qbhjfzagbczzmlpucyqu/sql).
2. Choose the specific file above corresponding to the section you want to update.
3. Paste and click **Run**.
