# 06 — Page Object Model

The POM is intentionally **thin**: it handles navigation and screenshots only.
It never evaluates compliance — that is the job of `src/validation`.

## Class hierarchy

```mermaid
classDiagram
    class BasePortalPage {
        #page: Page
        +gotoResource(resourceId, blade)
        +waitForBladeLoaded()
        +screenshot(path)
    }
    class PortalHomePage {
        +open()
        +search(term)
    }
    class GlobalSearch {
        +searchResource(name)
        +openFirstResult()
    }
    class ResourceOverviewPage {
        +getResourceTitle()
        +locateValueByText(value)
    }
    class StorageAccountPage {
        +openConfigurationBlade(id)
        +openNetworkingBlade(id)
        +locateMinTlsVersion(value)
        +locatePublicNetworkAccess(value)
    }
    BasePortalPage <|-- PortalHomePage
    BasePortalPage <|-- GlobalSearch
    BasePortalPage <|-- ResourceOverviewPage
    ResourceOverviewPage <|-- StorageAccountPage
```

Files: [../src/portal/](../src/portal/)

## Deep-link navigation (critical)

Instead of clicking through global search for every resource, navigate directly
using the resource id:

```
https://portal.azure.com/#@{tenantId}/resource{resourceId}/{blade}
```

Example blades: `overview`, `configuration`, `networking`, `tags`.

Benefits:

- Removes most DOM coupling from the navigation path.
- Deterministic and fast — no dependency on search suggestion timing.
- The only selectors that matter are those for the **value being highlighted**.

## Waiting strategy

The portal is an iframe-heavy SPA. `waitForBladeLoaded()` waits for a blade
heading (`[role="heading"]`) to become visible before interacting. Prefer
role/label-based locators over brittle CSS selectors.

## When to use global search

`GlobalSearch` exists for name-based discovery demos or when a resource id is not
known ahead of time. The validation pipeline always uses deep links.
