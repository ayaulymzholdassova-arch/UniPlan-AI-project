# UniPlan AI – AI-powered study planner for university students

Upload a syllabus or assignment description → Gemini extracts deadlines and tasks → generates a personalised weekly study plan → (after confirmation) adds it to Google Calendar.

**Stack:** plain HTML/CSS/JS (ES modules, no build step) · Firebase Auth + Firestore · Google Gemini API · Google Calendar API.

## MVP features
- Registration / login (Firebase Auth, email + password)
- Upload PDF, DOCX, TXT, MD or images (scans work – Gemini reads them natively)
- AI deadline & task extraction, with type / priority / hour estimates
- Editable task list, done checkboxes, progress bar (stretch: progress tracking)
- AI weekly study plan respecting your free hours per day and due dates (invalid sessions are filtered out by `validatePlan`)
- Google Calendar export, only after the student confirms the event list

## Setup (≈10 minutes)
1. **Firebase** – console.firebase.google.com → create project → *Authentication → Email/Password* enable → *Firestore Database* create → paste `firestore.rules` into Rules → *Project settings → Web app* and copy the config.
2. **Gemini** – create a free key at https://aistudio.google.com/apikey.
3. **Google Calendar** – Google Cloud Console (same project) → enable *Google Calendar API* → *OAuth consent screen* (External, add your Google account as test user) → *Credentials → OAuth client ID → Web application*, add `http://localhost:8080` to *Authorized JavaScript origins*.
4. Put all values into `js/firebase-config.js`.
5. Run locally: `python3 -m http.server 8080` and open http://localhost:8080
6. Try it with `sample/syllabus.txt`.

Deploy: `firebase deploy --only hosting,firestore:rules` (add your hosting domain to the OAuth origins and Firebase authorized domains).

## Evaluation (targets from the proposal)
```bash
node eval/unit.test.mjs                       # offline logic tests
GEMINI_API_KEY=... node eval/evaluate.mjs     # deadline accuracy (target 90%), classification (85%)
```
Add more labelled documents to `eval/dataset.json` (real syllabi, anonymised) for a meaningful result. User satisfaction (target 80%) is measured with a short survey (e.g. 5-point scale, % rating ≥4) after students try the app.

## Privacy & security
- Firestore rules: each user can only access `users/{their uid}`.
- Files are processed in the browser and sent only to Gemini; the original files are not stored.
- The Gemini key in the browser is acceptable for a demo; for production move the calls to a Firebase Cloud Function.

## Structure
```
index.html          UI (auth, tasks, plan, calendar dialog)
js/app.js           app logic, Firebase auth + Firestore
js/gemini.js        prompts, JSON schemas, plan validation
js/files.js         file → text / inline data
js/calendar.js      Google Calendar OAuth + event creation
eval/               unit tests + accuracy evaluation
```

## Team
Zholdasova Ayaulym (PM & AI) · Zhunaitov Almat (Frontend) · Nurgaiyp Yelzhan (Backend & Testing)
