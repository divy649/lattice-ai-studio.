# Lattice AI Studio

A full-stack AI workspace powered by Google Gemini, with credit-based plans, Firebase sign-in and server-side access control.

## Features
- **AI Chat** with four modes (Gemini Reasoning, Architect, Writer, Consensus), three reasoning depths (Fast, Balanced, Deep) and optional live web search
- **Multi-Mode Arena** that runs one prompt through several modes side by side and combines the results
- **AI App Suite** with six ready-made tools, including a code architect, web researcher, data structurer and prompt optimizer
- **Saved Library** for past results, plus voice narration
- **Plans and credits** with a free Starter plan and paid Plus and Pro plans
- **Owner Console** for approving upgrade requests and managing plans

All modes run on Google Gemini. The modes are different working styles, not different AI providers.

## Credits
| Action | Credits |
| --- | --- |
| Chat or app run | 1 |
| Web search | 2 |
| Voice narration | 2 |
| Deep reasoning or Consensus mode | 3 |
| Multi-Mode Arena | 4 |

Starter: 5 credits per day. Plus: 150 credits per month. Pro: 600 credits per month.

## Security
- Plan, feature and credit checks run on the server, not only in the browser
- Credits are charged before each model call, with a guard against simultaneous requests
- Firestore security rules stop users changing their own plan, limit or role, and stop them resetting their credit counter (see `firestore.rules` and `security_spec.md`)
- API keys stay on the server

## Tech stack
React, Vite, TypeScript, Express (`server.ts`), Firebase Authentication, Cloud Firestore, Google Gemini API.

## Run locally
1. Install dependencies: `npm install` (add `--legacy-peer-deps` if you see a peer dependency error)
2. Copy `.env.example` to `.env` and set `GEMINI_API_KEY`
3. Start the app with the dev script in `package.json`
4. Publish `firestore.rules` to your Firebase project

## Status
Upgrades are approved manually by the owner. Online payment is not built yet.
