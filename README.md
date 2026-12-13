# AIChatX – AI-Powered Collaborative Coding Platform

AIChatX is a full-stack collaborative coding platform that combines AI-powered code generation, real-time communication, and browser-based code execution. Users can create coding projects, collaborate through project chat, generate application code using Google Gemini AI, edit generated files, and run applications in the browser using WebContainers.

## Screenshots

### Login
![AIChatX login page](screenshots/login.png)

### Project workspace and code editor
![AIChatX workspace showing the project file explorer and code editor](screenshots/workspace.png)

### Generated application running in the browser
![AIChatX Todo application preview running through WebContainers](screenshots/todo-preview.png)

## Features

- **Authentication:** user registration and login, bcrypt password hashing, JWT-based authentication, protected routes, and Redis-based token blacklisting.
- **Project management:** create projects, add collaborators, and persist project data in MongoDB.
- **Real-time collaboration:** project-based messaging using Socket.IO, with project membership checks.
- **AI code generation:** generate application files from natural-language prompts using Google Gemini AI and save generated file structures.
- **Browser execution:** edit project files and run generated applications using the WebContainer API, with an in-browser preview.

## Technology Stack

| Area | Technologies |
|---|---|
| Frontend | React, JavaScript, Tailwind CSS, Vite |
| Backend | Node.js, Express.js |
| Database | MongoDB, Mongoose |
| Real-time | Socket.IO |
| Authentication | JWT, bcrypt |
| Session/token management | Redis |
| AI | Google Gemini API |
| Browser execution | WebContainer API |

## Architecture

The React frontend communicates with the Express backend through REST APIs and Socket.IO. The backend handles authentication, project operations, database access, and Gemini requests. MongoDB stores user and project data; Redis supports token blacklisting. The WebContainer API runs generated frontend projects inside the browser.

```text
React Frontend ---- REST API ---- Express Backend ---- MongoDB
       |                              |
       +-------- Socket.IO -----------+---- Redis
       |                              |
       +---- WebContainer API          +---- Gemini API
                  |
            App Preview
```

## Project Structure

```text
AICHATX/
├── backend/
│   ├── controllers/
│   ├── middleware/
│   ├── models/
│   ├── routes/
│   ├── services/
│   ├── test/
│   ├── app.js
│   ├── server.js
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── auth/
│   │   ├── config/
│   │   ├── context/
│   │   ├── routes/
│   │   └── screens/
│   └── package.json
├── screenshots/
└── README.md
```

## Setup and Run

### Prerequisites

- Node.js and npm
- MongoDB (local instance or MongoDB Atlas)
- Redis-compatible service
- Google Gemini API key

### 1. Clone the repository

```bash
git clone https://github.com/ayushimittal1412/AICHATX.git
cd AICHATX
```

### 2. Configure and start the backend

```bash
cd backend
npm install
```

Create `backend/.env` using `backend/.env.example` as a guide. Set valid values for the MongoDB URI, JWT secret, Redis connection, Gemini API key/model, and CORS origin. Do not commit this file.

Typical variables (use the exact names expected by the project):

```env
PORT=3000
MONGODB_URI=your_mongodb_connection_string
JWT_SECRET=your_long_random_secret
REDIS_HOST=127.0.0.1
REDIS_PORT=6379
REDIS_PASSWORD=
GOOGLE_AI_KEY=your_google_ai_api_key
GOOGLE_AI_MODEL=your_supported_gemini_model
GOOGLE_AI_TIMEOUT_MS=90000
CORS_ORIGIN=http://localhost:5173
```

Start the backend using the script in `backend/package.json` (for the current setup):

```bash
npm start
```

### 3. Configure and start the frontend

Open a second terminal from the repository root:

```bash
cd frontend
npm install
```

Create `frontend/.env` with:

```env
VITE_API_URL=http://localhost:3000
```

Start the frontend:

```bash
npm run dev
```

Open the local URL printed by Vite, usually `http://localhost:5173`. Ensure MongoDB and Redis are reachable before testing registration, login, or project operations.

## Testing

Backend unit tests:

```bash
cd backend
npm test
```

Backend syntax check (if the package script is present):

```bash
npm run check
```

Frontend lint:

```bash
cd frontend
npm run lint
```

Key workflows to verify before submission: registration/login, project creation, collaborator invitation, real-time messaging, Gemini generation, generated-file persistence, and WebContainer execution.

## Code0 – AI-Assisted Development

The Code0 VS Code extension was used to review and understand the existing AIChatX codebase. The following activities describe the review tasks carried out; findings were treated as recommendations and checked against the source code.

1. **Architecture review:** asked Code0 to explain frontend/backend communication, authentication, Socket.IO collaboration, Gemini generation, and WebContainer execution. Independently reviewed the corresponding source folders and entry points.
2. **Authentication and security review:** reviewed JWT handling, password hashing, protected routes, and Redis token blacklisting. Checked the relevant middleware, routes, and services; identified security improvements for further work.
3. **Socket.IO review:** examined project rooms, connection authentication, and membership checks. Manually verified that messages between collaborators appeared without a page refresh.
4. **AI generation review:** examined prompt handling, Gemini response processing, and generated file persistence. Tested a sample generation and checked that project files remained available after refresh.
5. **Testing and reliability review:** reviewed the existing AI service tests and asked Code0 to identify missing coverage. Confirmed the existing test results and documented additional integration tests as future work.

Only claim tasks and verification steps that you personally performed. Code0 recommendations are not evidence that a suggested fix has been implemented.

## Known Limitations and Future Improvements

- Expand automated test coverage for authentication, project APIs, Socket.IO, and WebContainer workflows.
- Improve graceful behavior when Redis or external AI services are unavailable.
- Add rate limiting and stronger input validation to sensitive endpoints.
- Improve handling of concurrent AI-generation requests.
- Protect manual editor changes when generated files are updated.
- Improve live synchronization and error feedback for code execution.

## Author

**Ayushi Mittal**  
B.Tech, Artificial Intelligence and Machine Learning  
Manipal University Jaipur  
GitHub: [ayushimittal1412](https://github.com/ayushimittal1412)

**Repository:** https://github.com/ayushimittal1412/AICHATX
