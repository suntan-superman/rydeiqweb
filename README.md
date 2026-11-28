# AnyRyde React web

Marketing, onboarding, operator and medical UI. Use the package Yarn lockfile for dependency installation. Configure client Firebase settings using the names read by the local Firebase initialization module. Never put service-account or payment-provider secrets in a client bundle.

## Available scripts

| Command | Manifest entry |
|---|---|
| `yarn start` | `react-scripts start` |
| `yarn build` | `react-scripts build && node scripts/prerender-meta.js` |
| `yarn test` | `react-scripts test` |
| `yarn eject` | `react-scripts eject` |

## Firebase and verification

The multi-project checkout uses [the workspace configuration](../firebase.json) for candidate database and Storage rules. See the [AR-01 completion report](../AR-01_COMPLETION_REPORT.md) for emulator commands, deployment restrictions, recovered Functions, and compatibility gaps. The app-local Functions and backup directories are historical copies. Two CRA routing checks in `src/App.test.js` exercise the legacy comparison and press redirects. The shared rules suite runs from the workspace root using the web package dependencies.

Start from the app directory with `yarn install --frozen-lockfile` and `yarn start`. The [documentation index](docs/README.md) records earlier design and implementation work. Use current source, manifests and release evidence when determining feature availability.
