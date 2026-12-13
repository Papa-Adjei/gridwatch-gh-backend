# GridWatch GH – Backend

## Project Overview
The GridWatch GH backend provides the server-side functionality for the Community Power Outage Log & Backup Planner.

It handles user authentication, outage reports, voting, safety tips, saved tips and safety advisories.

## Live API
https://gridwatch-gh-backend.onrender.com

## Frontend
https://gridwatch-gh-frontend.onrender.com

## Technologies
- Node.js
- Express.js
- PostgreSQL
- JavaScript
- JSON Web Tokens (JWT)
- Render

## Features
- User registration and authentication.
- User login and logout.
- Outage report submission.
- Retrieving outage reports.
- Voting on outage reports.
- Retrieving safety tips.
- Saving safety tips.
- Retrieving safety advisories.
- PostgreSQL database integration.

## Installation

1. Clone this repository.
2. Open the project folder in a terminal.
3. Install dependencies:

```bash
npm install
```

4. Create a `.env` file in the project root.
5. Configure the required environment variables:

```env
DATABASE_URL=your_postgresql_connection_string
JWT_SECRET=your_secret_key
NODE_ENV=development
```

6. Set up the PostgreSQL database using:

```text
database/schema.sql
```

7. Start the server:

```bash
npm start
```

## Deployment
The backend is deployed using Render and communicates with the GridWatch GH frontend.

## Database
PostgreSQL is used to store user accounts, outage reports, votes, safety tips, saved tips and safety advisories.

## Developer
Project: GridWatch GH
