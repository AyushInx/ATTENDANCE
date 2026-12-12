# Attendance Tracker

An offline-first Android attendance tracking app for students built with Expo, React Native, TypeScript, Expo Router, SQLite + Drizzle ORM, and a companion Node + Express + Prisma auth server.

## Features

- **Subject Management**: Add, edit, archive, restore, and delete subjects with pastel colors, teacher, room, class type (lecture / lab / tutorial), and attendance target % (default 75%).
- **Mid-Semester Offset**: Enter classes already held, already present, and already absent (validated `present + absent <= held`) plus an optional start date.
- **Weekly Routine**: Add multiple weekly class slots per subject and browse a 7-day timetable spread.
- **Today Screen**: Timeline view of today's classes with Present / Absent / No Class quick actions and an undo snackbar.
- **Class Reminders**: Local weekly notifications scheduled before each class (configurable lead time), with Present / Absent notification action buttons that record attendance in the background without opening the app.
- **Calendar & Missed Markings**: Color-coded monthly calendar; tap any date to view/edit past attendance, mark the whole day as no class or holiday, or add one-off extra classes.
- **Bulk Holidays**: Mark a date range as a holiday.
- **Skip / Attend Guidance**: Automatically shows "you can skip N more classes" or "attend N more classes to reach target".
- **Statistics**: Overall attendance ring, per-subject progress rings, weekly present/absent bar charts, monthly overview chart, and present streak.
- **Settings & Exports**: Reminder lead time, notifications toggle, semester reset (archive all), CSV export, PDF report export, JSON backup & restore, and logout.

## Tech Stack

### Mobile App
- **Framework**: Expo (managed SDK 58) + React Native + TypeScript
- **Navigation**: Expo Router
- **Local Storage**: `expo-sqlite` + Drizzle ORM (`drizzle-orm/expo-sqlite`)
- **State & Forms**: Zustand, `react-hook-form` + `zod`
- **Fonts & Icons**: `@expo-google-fonts/playfair-display`, `@expo-google-fonts/nunito`, `lucide-react-native` (`strokeWidth={1.5}`)
- **Charts**: `react-native-svg` (custom `ProgressRing` & `BarChart`)
- **Notifications**: `expo-notifications` + `expo-task-manager`
- **Auth Token Storage**: `expo-secure-store`

### Auth Server (`/server`)
- Node.js + Express + TypeScript
- Prisma ORM + PostgreSQL
- JWT (`jsonwebtoken`) + `bcryptjs`
- Nodemailer SMTP or Resend API for 6-digit OTP password reset emails (10-minute expiry)

## Getting Started

### Prerequisites
- Node.js 18+
- npm 10+
- PostgreSQL (for `/server`)
- EAS account (for cloud APK builds) or Android Studio (for local Android builds)

### 1. Mobile App Setup

```bash
# Install dependencies (pass --legacy-peer-deps if npm reports peer dependency conflicts)
npm install --legacy-peer-deps

# Run unit tests
npm test

# Typecheck & lint
npx tsc --noEmit
npx expo lint

# Start the Expo dev server
npx expo start

# Or launch on Android emulator/device (development build required for full notification features)
npx expo run:android
```

### 2. Auth Server Setup (`/server`)

```bash
cd server

# Install dependencies
npm install

# Create your environment file
cp .env.example .env
# Edit .env with PostgreSQL DATABASE_URL, JWT_SECRET, and SMTP or RESEND_API_KEY

# Generate Prisma client & run migrations
npx prisma generate
npx prisma migrate dev --name init

# Start the server in development mode
npm run dev
```

On an Android emulator, set the auth server URL (in Login -> auth server settings or Profile -> server) to `http://10.0.2.2:3000`, or run `adb reverse tcp:3000 tcp:3000` when using `http://localhost:3000`.

### Server Environment Variables

| Variable | Description |
|----------|-------------|
| `DATABASE_URL` | PostgreSQL connection string — for serverless (Vercel + Supabase), use the transaction pooler on port `6543` with `?pgbouncer=true&connection_limit=1` (e.g. `postgresql://postgres.<ref>:<password>@aws-1-<region>.pooler.supabase.com:6543/postgres?pgbouncer=true&connection_limit=1`) |
| `DIRECT_URL` | Direct non-pooled PostgreSQL connection string on port `5432` used by Prisma CLI migrations (`db.<ref>.supabase.co:5432`) |
| `JWT_SECRET` | Secret key used to sign JWT tokens |
| `JWT_EXPIRES_IN` | Token expiration duration (default: `30d`) |
| `SMTP_HOST` | SMTP host for Nodemailer (e.g. `smtp.gmail.com`) |
| `SMTP_PORT` | SMTP port (e.g. `587`) |
| `SMTP_USER` | SMTP username |
| `SMTP_PASS` | SMTP password / app password |
| `RESEND_API_KEY` | Optional Resend API key (used instead of SMTP if set) |
| `EMAIL_FROM` | Sender address for OTP emails |
| `PORT` | Server port (default: `3000`) |

## Building the Android APK

`eas.json` configures the `preview` profile with `"android": { "buildType": "apk" }`:

```bash
# Log in to EAS (one-time)
npx eas-cli@latest login

# Build an installable Android APK in the cloud
npx eas-cli@latest build -p android --profile preview
```

> Also works with globally installed EAS CLI: `eas build -p android --profile preview`.

## Project Structure

```
├── app/                     # Expo Router screens
│   ├── _layout.tsx          # Root layout (fonts, DB init, notifications, auth guard)
│   ├── index.tsx            # Splash & initial redirect
│   ├── routine.tsx          # Weekly timetable spread
│   ├── (auth)/              # Auth flow: login, signup, forgot-password, otp, reset-password
│   ├── (tabs)/              # Main tabs: index (Today), subjects, calendar, stats, profile
│   └── subject/             # Subject screens: [id] detail, add, edit
├── src/
│   ├── __tests__/           # Jest unit tests (percentage calculation & edge cases)
│   ├── components/          # UI primitives, charts, decorative SVGs, SubjectForm
│   ├── db/                  # Drizzle schema, SQLite connection, queries, backup/restore
│   ├── store/               # Zustand stores (auth, subjects, settings)
│   ├── theme/               # Design tokens (colors, typography, spacing, radii, shadows)
│   ├── types/               # TypeScript models
│   └── utils/               # Percentage math, dates, notifications, validation, CSV/PDF export
├── server/                  # Express + Prisma + PostgreSQL auth & OTP service
├── app.json                 # Expo config (light mode, edge-to-edge, plugins)
├── eas.json                 # EAS Build profiles (preview -> APK)
└── index.ts                 # App entry (background notification task + expo-router/entry)
```
