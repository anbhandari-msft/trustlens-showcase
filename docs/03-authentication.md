# 03 — Authentication

There are **two independent authentication planes**.

## 1. Data plane (Azure Resource Graph / ARM SDKs)

Handled by `@azure/identity`'s `DefaultAzureCredential` in
[../src/auth/credential.ts](../src/auth/credential.ts).

Resolution order:

1. **Environment / service principal** — `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_TENANT_ID`
2. **Managed identity** — when running inside Azure (VM, Container Apps, etc.)
3. **Azure CLI** — `az login` for local development

```mermaid
flowchart LR
    DAC[DefaultAzureCredential] --> ENV[Env / Service Principal]
    DAC --> MI[Managed Identity]
    DAC --> CLI[az login]
```

### Required RBAC

The identity needs **Reader** on the target subscriptions (Resource Graph honors
RBAC). No write permissions are required. See [11-security-compliance.md](11-security-compliance.md).

## 2. Portal plane (Playwright)

The Azure Portal requires interactive SSO + MFA. We capture the session **once**
into a reusable `storageState` file and reuse it headlessly.

```bash
npm run auth:capture   # opens a browser; complete login + MFA manually
```

This runs [../src/auth/portalLogin.ts](../src/auth/portalLogin.ts) and writes
`./.auth/state.json` (path configurable via `PORTAL_STORAGE_STATE`).

```mermaid
sequenceDiagram
    participant U as User
    participant PW as Playwright (headed)
    participant AAD as Entra ID
    U->>PW: npm run auth:capture
    PW->>AAD: navigate to portal.azure.com
    U->>AAD: interactive login + MFA
    AAD-->>PW: authenticated session
    PW->>PW: context.storageState() -> .auth/state.json
```

### Session lifetime & rotation

- Portal sessions expire; when a headless run redirects to login, re-run `auth:capture`.
- **Sign-in verification:** before capturing, the run probes the portal and checks
  the URL against `SIGNED_IN_URL_INCLUDES` (default `portal.azure.com`). If it lands
  on a login page (an expired/invalid `storageState`), it warns once, records an
  `evidenceError` on every finding, and still writes reports — it never screenshots
  a login form as evidence. See `isLoginUrl` / `assertSignedIn` in `src/portal`.
- `.auth/` is **git-ignored** — never commit session state.
- For unattended CI, prefer a dedicated automation account and refresh the state
  on a schedule.

## Security notes

- Secrets come only from environment variables / `.env` (git-ignored).
- No credentials are ever written into screenshots or reports (see redaction in
  [11-security-compliance.md](11-security-compliance.md)).
