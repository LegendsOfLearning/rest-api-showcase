# Legends REST API Showcase

Build a practice assignment, launch it as a learner and inspect the results with the Legends of Learning V3 REST API. Showcase connects to one OAuth application at a time.

Create separate OAuth applications for testing and live learners. Both use `https://api.legendsoflearning.com/api/v3`. Sign in to the test app and compare the `id` from `GET /applications/me` with your expected application ID. If they match, create a synthetic teacher and learner.

## API examples

### Authentication

Showcase exchanges the OAuth client ID and secret for an access token and stores it in an HTTP-only session cookie. Next.js route handlers make API calls on the server.

### Content and standards

Search the catalog, inspect content metadata and look up the standard and standard-set IDs for an assignment.

### Users and launch

Create test accounts and generate teacher login links. Build standard, content, fluency or multi-activity assignments. Generate a join link for a learner or a partner instant-join URL.

### Server SDK

Start with the [Node.js client](public/partner-api-node/v1/README.md) for OAuth client credentials, application identity, web joins and assignment reports. Check the [production OpenAPI schema](https://api.legendsoflearning.com/api/v3/docs/openapi) for `GET /v3/assignments/{id}/sessions` before using [session monitoring](docs/api-documentation.md#assignment-sessions) in Node SDK 1.1.0. The server can read activity and gameplay time without installing the browser SDK.

### Player SDK v1

To display updates next to a game, follow the [embedded game quickstart](docs/api-documentation.md#player-sdk-v1) to launch a single mini-game in an iframe. Copy the [browser module](public/partner-sdk/v1/index.mjs) and [TypeScript declarations](public/partner-sdk/v1/index.d.mts) together. Check that the test app receives v1 events.

### Maintained partner guide

The [API guide](docs/api-documentation.md) walks through authentication, user IDs, assignments, Awakening launches and reporting. Showcase renders the same file at `/docs`. [Open the fluency builder](https://api-showcase.legendsoflearning.com/login?environment=production&next=%2Fassignments%2Fbuild%3Ftype%3Dfluency) with the test app.

### Source map

| Task | File |
| --- | --- |
| Sign in with OAuth client credentials | `src/app/api/auth/login/route.ts` |
| Forward API requests | `src/app/api/[...legends]/route.ts` |
| Check the public OpenAPI link | `src/app/api/reference/openapi/route.ts` |
| Call typed endpoint helpers | `src/lib/api/endpoints.ts` |
| Create assignments and join links | `src/components/assignments/AssignmentLauncher.tsx` |
| Check launches and player branding | `src/app/partners/page.tsx` |

## Partner management

Use the private Legends Partner Portal to create apps, manage team access, rotate or revoke credentials and edit branding.

## Local setup

### Prerequisites

- Node.js v18 or later
- pnpm or npm
- Legends API OAuth client credentials for one test application

### Install

```bash
git clone https://github.com/LegendsOfLearning/rest-api-showcase.git
cd rest-api-showcase
pnpm install
```

### Environment

Create `.env` in the repository root.

```env
LEGENDS_API_URL=https://api.legendsoflearning.com/api
NEXT_PUBLIC_APP_URL=http://localhost:3000
NEXT_PUBLIC_LEGENDS_OPENAPI_SPEC_URL=https://api.legendsoflearning.com/api/v3/docs/openapi
```

`NEXT_PUBLIC_LEGENDS_OPENAPI_SPEC_URL` defaults to the production schema shown above. Keep credentials and `.env` files out of Git and prompts.

### Run

```bash
pnpm dev
```

Open `http://localhost:3000`. Select **Production** and enter your test app’s client ID and secret. To change apps, sign out, sign in with the other credentials and check the application ID again. Signing out clears local cookies and leaves shared tokens valid.

## Project structure

```text
rest-api-showcase/
├── src/
│   ├── app/              # Next.js app router pages and route handlers
│   │   ├── assignments/  # Assignment list and builder
│   │   ├── content/      # Content detail and discovery
│   │   ├── users/        # User management examples
│   │   ├── standards/    # Standards browsing
│   │   ├── search/       # Search examples
│   │   ├── chat/         # Optional agent helper
│   │   └── docs/         # Public implementation guide
│   ├── components/       # React components
│   ├── lib/              # API clients and utilities
│   └── contexts/         # React contexts
├── docs/                 # Supplemental API notes
└── package.json
```

## Development

```bash
pnpm dev
pnpm build
npx tsc --noEmit
```

Use conventional commit subjects.

```text
feat(showcase): add launch example
fix(assignments): preserve target player selection
chore(docs): update source map
```

## Review checklist

- Keep the public app scoped to one OAuth application.
- Keep first-party partner management out of this repository.
- Use synthetic identities and the test app in examples.
- Do not commit API credentials or generated local artifacts.
- Run TypeScript and build checks for UI or API-client changes.

## Documentation

- API documentation notes: `docs/api-documentation.md`
- OpenAPI spec: `https://api.legendsoflearning.com/api/v3/docs/openapi`

## License

MIT License

Copyright (c) 2024 Legends of Learning

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
