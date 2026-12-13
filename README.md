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

### Verified Test Results

- Backend AI service unit tests: **4 passed**.
- Backend syntax check: Passed.
- Frontend lint: Passed.
- Authentication and login workflow: Manually tested.
- Project creation and loading: Manually tested.
- Real-time project messaging: Manually tested.
- Gemini code generation: Manually tested.
- Generated-file persistence after refresh: Manually tested.
- WebContainer Todo application execution: Manually tested.

Note: Comprehensive frontend, integration, and end-to-end automated tests remain future improvements.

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

I used the Code0 VS Code extension as an AI-assisted code review and development-support tool to understand the existing codebase, identify potential issues, and evaluate application reliability.

The following five tasks were performed:

### 1. Architecture Review
- **Task:** Review the MERN architecture and understand how the frontend, backend, REST APIs, Socket.IO, MongoDB, Gemini API, and WebContainers interact.
- **How Code0 helped:** Explained component responsibilities and highlighted areas that needed closer inspection.
- **Independent verification:** Inspected the relevant frontend and backend files and traced the main application workflows.
- **Outcome:** Improved understanding of the overall architecture and application data flow.

### 2. Authentication and Security Review
- **Task:** Review JWT authentication, bcrypt password hashing, protected routes, and Redis-based token blacklisting.
- **How Code0 helped:** Highlighted potential security and reliability concerns, including token handling and missing rate limiting.
- **Independent verification:** Inspected authentication middleware, routes, and Redis integration.
- **Outcome:** Identified security improvements to consider in future development.

### 3. Real-Time Collaboration Review
- **Task:** Review Socket.IO connections, project rooms, messaging, and collaborator access checks.
- **How Code0 helped:** Highlighted potential issues involving connection authentication, membership validation, and socket management.
- **Independent verification:** Tested messaging between project collaborators and confirmed that messages appeared without refreshing the page.
- **Outcome:** Verified the basic real-time messaging workflow and identified areas for additional testing.

### 4. Gemini AI Code Generation Review
- **Task:** Review Gemini prompt handling, response processing, error handling, and generated-file persistence.
- **How Code0 helped:** Identified potential failure scenarios involving invalid AI responses, API errors, and generated-file updates.
- **Independent verification:** Generated a sample Todo application, inspected its files, and refreshed the project to check persistence.
- **Outcome:** Verified the basic AI code-generation and file-persistence workflow.

### 5. Testing and Reliability Review
- **Task:** Review existing backend tests and identify missing test coverage.
- **How Code0 helped:** Suggested additional frontend, integration, and end-to-end testing scenarios.
- **Independent verification:** Ran the existing backend unit tests and manually checked the main application workflows.
- **Outcome:** Confirmed that the existing backend unit tests passed and documented opportunities for broader test coverage.

### Overall Experience

Code0 helped me understand unfamiliar parts of the codebase, review implementation decisions, and identify potential improvements. I treated its suggestions as recommendations, independently inspected the relevant source code, and tested application workflows before considering findings verified.

The tool supported my development process, while implementation decisions and final verification remained my responsibility.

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
