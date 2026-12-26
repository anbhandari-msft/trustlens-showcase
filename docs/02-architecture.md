# 02 — Architecture

## Components

```mermaid
flowchart TB
    subgraph Discovery
      Q[queries.ts<br/>KQL catalog] --> RGC[resourceGraphClient.ts]
      RGC --> RR[ResourceRecord model]
    end
    subgraph Validation
      RE[RuleEngine] --> VR[validateResource.ts]
      RR --> VR
      VR --> F[Finding model]
    end
    subgraph Evidence
      POM[Page Object Model] --> ANN[annotate.ts]
      F --> POM
      ANN --> PNG[(evidence PNGs)]
    end
    subgraph Reporting
      F --> RM[ReportModel]
      RM --> J[jsonReporter]
      RM --> H[htmlReporter]
      H --> P[pdfReporter]
    end
    ORCH[orchestrator/runCompliance.ts] --> Discovery
    ORCH --> Validation
    ORCH --> Evidence
    ORCH --> Reporting
```

## End-to-end sequence

```mermaid
sequenceDiagram
    participant O as Orchestrator
    participant ARG as Resource Graph
    participant V as Validation Engine
    participant PW as Playwright
    participant R as Reporters

    O->>ARG: KQL query (paginated)
    ARG-->>O: ResourceRecord[]
    O->>V: validate(records, rules)
    V-->>O: Finding[]
    O->>PW: for each failure -> deep-link + highlight
    PW-->>O: annotated PNG paths
    O->>R: buildReport(findings)
    R-->>O: compliance.json / .html / .pdf
```

## Module boundaries

| Layer | Responsibility | Must NOT do |
|---|---|---|
| `discovery/` | Fetch authoritative data via ARG | Evaluate compliance |
| `rules/` + `validation/` | Evaluate rules against records | Touch the browser |
| `portal/` (POM) | Navigate + screenshot | Evaluate compliance |
| `evidence/` | Annotate + capture | Decide pass/fail |
| `reporting/` | Serialize findings | Re-query Azure |
| `orchestrator/` | Wire the phases together | Contain business rules |

## Key design properties

- **Deterministic correctness**: compliance results depend only on ARG data + rules.
- **Portal-change isolation**: only `portal/` and `evidence/` are sensitive to DOM changes.
- **Configurable evidence phase**: `EVIDENCE_MODE=failures|all|none` (see [03](03-authentication.md)/[13](13-runbook.md)).

## Full pipeline (including optional downstream stages)

The diagrams above show the deterministic core. The orchestrator also drives
three optional, failure-safe stages after reporting — AI enrichment, remediation
export, and Azure DevOps publishing. The flow below is the complete picture
(source: `orchestrator/runCompliance.ts`).

```mermaid
flowchart TD
  start([npm run compliance<br/>src/index.ts]) --> cfg[env.ts<br/>typed, validated config]

  cfg --> D

  subgraph DISC["① Discovery — discovery/"]
    D[discoverResources<br/>+ complianceQueries scope] --> ARG[(Azure Resource Graph)]
    ARG --> DR[Resource records]
  end

  DR --> V

  subgraph VAL["② Validation — rules/ · validation/"]
    RE[RuleEngine.loadFromDirectory<br/>./rules/*.rule.json] --> VR
    V[validateResource per resource] --> VR[Finding array<br/>pass / fail — SOURCE OF TRUTH]
  end

  VR -->|EVIDENCE_MODE<br/>all / failures / none| E

  subgraph EVI["③ Evidence — portal/ · evidence/ (optional)"]
    E{portal storage<br/>state present?} -->|no| Eskip[record evidenceError<br/>continue]
    E -->|yes| Probe[probe signed-in<br/>fail fast]
    Probe --> Cap[per-finding isolated context<br/>goto blade → mask frames →<br/>highlight & capture PNG]
    Cap --> EP[evidencePath on finding]
  end

  EP --> AI
  Eskip --> AI

  subgraph AIS["④ AI enrichment — ai/ (optional, AI_ENRICHMENT)"]
    AI{enabled &&<br/>failures > 0?} -->|yes| AOAI[enrichFindings →<br/>Azure OpenAI]
    AOAI --> AD[draft explanation + remediation<br/>LABELED, never alters verdict]
    AI -->|no / error| ADn[unavailable / disabled marker]
  end

  AD --> R
  ADn --> R

  subgraph REP["⑤ Reporting — reporting/"]
    R[buildReport] --> RM[redactReport<br/>mask sensitive]
    RM --> J[compliance.json]
    RM --> H[compliance.html]
    H --> P[compliance.pdf<br/>inherits masked HTML]
  end

  J --> REM

  subgraph REMS["⑥ Remediation export — remediation/ (on by default)"]
    REM[buildRemediationExport<br/>from RAW failed findings] --> RJ[remediation.json]
    REM --> RC[remediation.csv]
    REM --> CAND[candidates<br/>tags + candidateId hash]
  end

  CAND -->|ADO_PUBLISH?| ADO

  subgraph ADOS["⑦ Azure DevOps publish — devops/ (off by default)"]
    ADO{live configured?<br/>ADO_DRY_RUN=false<br/>+ org/project} -->|no| DRY[dry-run<br/>devops-payloads.json]
    ADO -->|yes| LIVE[per candidate:<br/>find by candidateId]
    LIVE -->|exists && !force| SKIP[skip — idempotent]
    LIVE -->|new / force| CW[createWorkItem<br/>+ enriched tags]
    CW --> ATT[uploadAttachment<br/>evidence PNG → relation]
    CW --> WI[(ADO Work Items)]
    ATT --> WI
  end

  classDef det fill:#123,stroke:#3ea6ff,color:#eaf1fb;
  classDef opt fill:#132,stroke:#57e3c4,color:#eaf1fb;
  classDef ext fill:#221,stroke:#ffcf6b,color:#eaf1fb;
  class DISC,VAL,REP,REMS det;
  class EVI,AIS,ADOS opt;
  class ARG,AOAI,WI ext;
```

Blue = deterministic core (always runs); teal = optional, failure-safe stages;
amber = external systems.

## Full end-to-end sequence

```mermaid
sequenceDiagram
  autonumber
  actor U as Operator
  participant O as Orchestrator<br/>runCompliance
  participant ARG as Azure Resource Graph
  participant RULES as RuleEngine (./rules)
  participant PW as Playwright / Azure Portal
  participant AOAI as Azure OpenAI
  participant FS as output/reports
  participant ADO as Azure DevOps

  U->>O: npm run compliance
  O->>ARG: query resources (scoped)
  ARG-->>O: resource records
  O->>RULES: load declarative rules
  O->>O: validateResource → Finding[] (pass/fail)
  Note over O: Deterministic verdict is now fixed.

  opt EVIDENCE_MODE ≠ none
    O->>PW: probe signed-in (fail fast)
    loop each finding (bounded concurrency)
      O->>PW: goto blade, mask frames, capture PNG
      PW-->>O: evidencePath (or evidenceError)
    end
  end

  opt AI_ENRICHMENT && failures>0
    O->>AOAI: masked finding context
    AOAI-->>O: draft explanation + remediation (labeled)
    Note over O,AOAI: AI never changes status/expected/actual.
  end

  O->>FS: write compliance.json / .html / .pdf (masked)

  opt REMEDIATION_EXPORT (default on)
    O->>FS: write remediation.json / .csv (candidates)
  end

  opt ADO_PUBLISH
    alt dry-run (default)
      O->>FS: write devops-payloads.json
    else live (ADO_DRY_RUN=false + org/project)
      loop each candidate
        O->>ADO: find work item by candidateId
        alt exists && !ADO_FORCE
          ADO-->>O: skip (idempotent)
        else
          O->>ADO: create work item (+ tags)
          O->>ADO: upload evidence attachment
          ADO-->>O: work item id
        end
      end
    end
  end

  O-->>U: console summary + artifacts
```

## Failure-safety model

```mermaid
flowchart LR
  CORE[Deterministic core<br/>Discovery → Validation → Reporting] --> OUT[[Authoritative reports<br/>ALWAYS produced]]

  EV[Evidence capture] -. failure logged .-> OUT
  AIx[AI enrichment] -. failure logged .-> OUT
  REMx[Remediation export] -. failure logged .-> OUT
  ADOx[ADO publish] -. failure logged .-> OUT

  classDef core fill:#123,stroke:#3ea6ff,color:#eaf1fb;
  classDef opt fill:#132,stroke:#57e3c4,color:#eaf1fb;
  class CORE,OUT core;
  class EV,AIx,REMx,ADOx opt;
```

**Invariant:** a failure in evidence, AI, remediation export, or ADO publish is
logged and degrades gracefully — it never aborts the run or erases the
deterministic compliance report. Rules decide pass/fail; everything downstream
only explains, proves, or routes.

### Env flags that gate each optional stage

| Stage | Flag (default) | Effect |
|---|---|---|
| ③ Evidence | `EVIDENCE_MODE` (`failures`) | `all` / `failures` / `none` |
| ④ AI | `AI_ENRICHMENT` (`false`) | drafts explanations/remediation for failures |
| ⑥ Remediation | `REMEDIATION_EXPORT` (`true`) | writes remediation.json/csv |
| ⑦ ADO | `ADO_PUBLISH` (`false`) | enable publish stage |
| ⑦ ADO | `ADO_DRY_RUN` (`true`) | preview payloads vs. live create |
| ⑦ ADO | `ADO_ATTACH_EVIDENCE` (`true`) | attach evidence PNG to work item |
| ⑦ ADO | `ADO_FORCE` (`false`) | bypass idempotency (re-create) |
