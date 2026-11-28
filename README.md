# AI Code Interview

> A full-stack AI-powered interview preparation platform built with FastAPI, React, and Google Gemini.

---
## 🌐 Live Demo

Frontend: https://ai-code-interview-frontend.onrender.com

Backend API: https://ai-code-interview.onrender.com

API Docs: https://ai-code-interview.onrender.com/docs

## 🚀 What it does

- Mock interviews with AI-driven feedback
- Resume analysis and optimization for job applications
- In-browser coding challenges with evaluation
- Personalized roadmap generation
- Job matching and company-specific preparation
- Resume PDF generation from optimized content

---

## 🌟 Features

- AI Interview Practice: simulated interviews with audio/text feedback
- Resume Upload & Analysis: parse, review, and score resumes
- Coding Challenges: practice problems with in-browser editor support
- Roadmap Generation: personalized study plans for interview readiness
- Auth & User Management: secure login, registration, and JWT token flow
- MongoDB Storage: store users, resumes, and session data
- AI Job Matching Engine: recommends suitable job roles, company fit percentage, salary estimation and skill gap       analysis using AI

---

## 🛠 Tech Stack

**Backend**
- Python 3.13+
- FastAPI
- MongoDB + Beanie ODM
- JWT authentication
- Google Gemini AI integration
- ReportLab for PDF generation

**Frontend**
- React + Vite
- Tailwind CSS
- Monaco Editor
- Lucide Icons
- Chart.js

---

## ⚙️ Local Setup

### Prerequisites
- Node.js 18+
- Python 3.11+
- MongoDB (local or Atlas)
- Google Gemini API key

### 1. Clone repository

```bash
git clone https://github.com/Arpita-Vaid/ai_code_interview.git
cd ai_code_interview
```

### 2. Backend setup

```bash
py -3.13 -m venv venv
venv\Scripts\activate  # Windows
# source venv/bin/activate  # macOS/Linux
pip install -r requirements.txt
```

If an existing `venv` was created with Python 3.10, stop the backend and rename that folder before creating the new environment. Reinstalling the requirements in the new venv will use Python 3.13.

Create a `.env` file in the project root with values such as:

```env
MONGODB_URI=your_mongodb_atlas_uri
SECRET_KEY=your_super_secret_key
ALGORITHM=HS256
ACCESS_TOKEN_EXPIRE_MINUTES=30
REFRESH_TOKEN_EXPIRE_DAYS=7
GEMINI_API_KEY=your_gemini_api_key_here
GOOGLE_CLIENT_ID=your-google-client-id
GOOGLE_CLIENT_SECRET=your-google-client-secret
GOOGLE_REDIRECT_URI=http://localhost:8000/auth/google/callback
FRONTEND_URL=http://localhost:5173
```

For local Google sign-in, add `http://localhost:8000/auth/google/callback` to the OAuth 2.0 client's **Authorized redirect URIs** in Google Cloud Console. Keep the production Render callback and frontend URLs configured in the Render backend environment.

Start the backend:

```bash
python -m uvicorn backend.app:app --reload --host 0.0.0.0 --port 8000
```

Open API docs at: [http://localhost:8000/docs](http://localhost:8000/docs)

### 3. Frontend setup

```bash
cd frontend
npm install
npm run dev
```

Open the app at: [http://localhost:5173](http://localhost:5173)

---

## 📁 Project Structure

```
ai_interview_platform/
├── backend/
│   ├── app.py                   # FastAPI entrypoint (uvicorn backend.app:app)
│   ├── core/                    # Config (.env loading), MongoDB/Beanie setup, Gemini client
│   │   ├── config.py
│   │   ├── database.py
│   │   └── gemini_service.py
│   ├── auth/                    # JWT handlers, Google OAuth, auth dependencies
│   ├── models/                  # Beanie ODM documents & Pydantic schemas
│   │   ├── documents.py
│   │   └── schemas.py
│   ├── routers/                 # FastAPI route handlers by domain
│   ├── services/                # AI interview, resume, roadmap, job matching & PDF engines
│   ├── data/                    # Static coding problems & interview question bank
│   └── templates/
│       └── resume/              # Jinja2 HTML resume templates
├── frontend/
│   ├── .env.example
│   ├── package.json
│   ├── tsconfig.json
│   ├── vercel.json
│   ├── vite.config.js
│   ├── public/
│   └── src/
│       ├── components/
│       ├── context/
│       ├── pages/
│       └── services/
│           └── api.js
├── scripts/                     # One-off database migration scripts
├── tests/                       # Automated test suite
├── .env.example
├── requirements.txt
├── runtime.txt
└── README.md
```

---

## 🔗 Main API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| POST | `/auth/register` | Register a new user |
| POST | `/auth/login` | Login and receive JWT tokens |
| POST | `/resume/upload` | Upload a resume |
| POST | `/resume/{id}/analyze` | Analyze a resume with AI |
| POST | `/resume/{id}/optimize` | Generate optimized resume content |
| GET | `/resume/{id}/optimization/{opt_id}/pdf` | Download the optimized resume PDF |
| POST | `/ai-interview/session/start` | Start an AI interview session |
| GET | `/roadmap/generate` | Generate a personalized study roadmap |

---



---

## 📄 License

MIT License


## ☁️ Deployment

- Frontend deployed on Render Static Site
- Backend deployed on Render Web Service
- Database hosted on MongoDB Atlas
- Authentication powered by Google OAuth