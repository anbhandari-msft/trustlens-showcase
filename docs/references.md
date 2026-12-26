# References

Curated external sources, mapped to the design decisions they support.
> Note: `learn.microsoft.com` paths occasionally change; verify before citing in
> formal deliverables.

## Azure Resource Graph & KQL — discovery (docs 02, 04)

- Azure Resource Graph overview
  https://learn.microsoft.com/azure/governance/resource-graph/overview
- Resource Graph query language (KQL subset)
  https://learn.microsoft.com/azure/governance/resource-graph/concepts/query-language
- Work with large data sets / pagination (`$skipToken`)
  https://learn.microsoft.com/azure/governance/resource-graph/concepts/work-with-data
- `@azure/arm-resourcegraph` (npm)
  https://www.npmjs.com/package/@azure/arm-resourcegraph

## Azure Identity / authentication (doc 03)

- `@azure/identity` (JavaScript) readme & `DefaultAzureCredential`
  https://learn.microsoft.com/javascript/api/overview/azure/identity-readme
- Azure SDK for JS — authentication overview
  https://learn.microsoft.com/azure/developer/javascript/sdk/authentication/overview

## Playwright — evidence, PDF, concurrency (docs 06, 07, 08, 10)

- Authentication / reusing `storageState`
  https://playwright.dev/docs/auth
- Screenshots
  https://playwright.dev/docs/screenshots
- `page.pdf()` — HTML to PDF
  https://playwright.dev/docs/api/class-page#page-pdf
- Parallelism & workers
  https://playwright.dev/docs/test-parallel
- Locators
  https://playwright.dev/docs/locators

## Compliance property sources — rule correctness (doc 05)

- Configure minimum TLS version for a storage account
  https://learn.microsoft.com/azure/storage/common/transport-layer-security-configure-minimum-version
- Configure Azure Storage firewalls and virtual networks (`publicNetworkAccess`)
  https://learn.microsoft.com/azure/storage/common/storage-network-security
- Use tags to organize your Azure resources
  https://learn.microsoft.com/azure/azure-resource-manager/management/tag-resources
- Azure Policy overview (enforcement; complements this tool)
  https://learn.microsoft.com/azure/governance/policy/overview

## RBAC / least privilege (doc 11)

- Azure built-in roles (Reader)
  https://learn.microsoft.com/azure/role-based-access-control/built-in-roles

## Engineering practices

- Architecture Decision Records (format)
  https://github.com/joelparkerhenderson/architecture-decision-record
- OWASP Top 10
  https://owasp.org/www-project-top-ten/
- C4 model for software architecture diagrams
  https://c4model.com/
