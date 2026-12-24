# @elements/work-clients

The clients, or customers, of a service business: the companies and people
it works for. Each client has a billing address, an hourly rate, payment
terms and contacts. The package adds a page that lists the clients and a
page for one client. Money is an integer number of cents.

## Integration

### Install

```bash Terminal
elements install @elements/work-clients
```

### Config Keys

No key must be set. The one key, `currency`, is under Configuration.

### Setup

```ts setup/packages.ts
import * as workClients from "@elements/work-clients";

workClients.configure({}, {
  authorize: () => true,
});
```

`authorize` is the one required hook. This one allows every visitor to
change clients.

### Routes

```ts index.ts
import clients from "#app/pages/clients";
import client from "#app/pages/client";

app.route("/clients", clients);
app.route("/clients/:id", client);
```

```ts app/pages/clients/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/work-clients/pages/clients";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html({ data: load(req, res) });
}
```

```ehtml app/pages/clients/template.ehtml
import "./style.css";
import type { ClientsData } from "@elements/work-clients/pages/clients";
import { Clients } from "@elements/work-clients/pages/clients/template";

<html lang="en" (data: ClientsData)>
  <head><title>{data.title}</title></head>
  <body>
    <Clients {data} links={{ client: (id) => `/clients/${id}` }} />
  </body>
</html>
```

```css app/pages/clients/style.css
@import "#app/shared/styles/page.css";
```

The client page is the same three files with `client` as the folder,
`ClientData`, and `<Client {data} links={{ clients: "/clients" }} />`.

### Menu

| Path | Label | Icon |
|---|---|---|
| `/clients` | Clients | `user` |

### Hooks

The optional hooks are `amounts`, `sections` and `onSaved`: see Hooks. The
package computes no amount and makes no invoice: with no `amounts` hook each
page shows a dash for Unbilled and Owes.

`elements scaffold show services` describes an app with
`@elements/work-clients`.

## Exports

Each function is exported from `@elements/work-clients`. The first five are
`@rpc` functions.

| Function | Result |
|---|---|
| `saveClient(input: NewClient): Client` | Adds a client, or with `input.id`, changes that client. A `NewClient` is `{ name: "North Mill", defaultRateCents: 15000 }` with the optional `id`, `billingEmail`, `addressLine1`, `addressLine2`, `city`, `region`, `postalCode`, `country`, `paymentTermsDays` and `userId`. Throws a `ValidationError` with a message for each wrong field. |
| `archiveClient(id: string): Client` | Sets the client's status to `archived`. The package has no function that deletes a client. |
| `restoreClient(id: string): Client` | Sets the client's status to `active`. |
| `saveContact(input: NewContact): Contact` | Adds a contact, or with `input.id`, changes that contact. A `NewContact` is `{ clientId, name: "Ana Ruiz" }` with the optional `id`, `title`, `email`, `phone` and `isPrimary`. A contact saved with `isPrimary: true` becomes the client's one primary contact. |
| `deleteContact(id: string): void` | Deletes a contact. |
| `listClients(filter?: { status?: ClientStatus }): Client[]` | The clients by name. |
| `listClientsPage(filter: { status?: ClientStatus; query?: string }, limit: number, offset: number): { clients: Client[]; total: number }` | One page of the clients by name whose name holds `query`. `total` counts every client the filter matches. |
| `findClient(id: string): Client` | Throws a `NotFoundError` when no client has the id. |
| `findClientByUserId(userId: string): Client \| null` | The client the user signs in as. The package creates no user: the app creates the user and saves its id as the client's `userId`. |
| `listContacts(clientId: string): Contact[]` | The primary contact first, then by name. |
| `clientRateCents(clientId: string): number` | The client's `defaultRateCents`. |
| `clientOptions(): ClientOption[]` | The active clients by name, each `{ id, name, defaultRateCents }`. |

A `Client` has the columns of `clients` under Tables.

`@elements/work-clients/models` exports the types, the enums and these
functions, which also run in the browser.

| Function | Returns |
|---|---|
| `addressLines(client): string[]` | The address, one string per line. |
| `cityAndRegion(client): string` | `"Portland, OR"`. |
| `formatMoney(cents, currency?): string` | `"$1,250.00"`. |
| `formatRate(cents, currency?): string` | `"$150.00/hr"`. |
| `termsLabel(days): string` | `"Net 30"`, and `"Due on receipt"` for 0. |
| `clientsQuery(filter, query?, page?): string` | `?status=all&q=north&page=3`. |
| `pageNumber(value): number`, `lastPage(total, pageSize): number` | The page a `?page=` value names, and the number of the last page. |
| `findAmounts(amounts, clientId)`, `amountsOf(amounts, clientId)` | One client's row, or null, or amounts of 0. |
| `totalAmounts(amounts): ClientAmounts` | The sum of every row. |
| `sortContacts(contacts)`, `withContact(contacts, saved)` | The contacts in order, and with one saved contact replaced or added. |
| `toCents(dollars)`, `toDollars(cents)` | Integer cents from dollars, and dollars from cents. |

`@elements/work-clients/templates/client-facts` exports
`<ClientFacts client={client} />`: the client's name, address lines and
billing email, for another page such as an invoice.

## Hooks

Each hook may return a promise, and the package awaits it.

| Hook | Type | Meaning |
|---|---|---|
| `authorize` | `(action: WorkClientsAction) => boolean \| Promise<boolean>` | Called first in each page's `load` and each `@rpc` function. Only `true` allows the action. Any other answer, and no hook, is a `ForbiddenError`. An error the hook throws is thrown on unchanged. |
| `amounts` | `(clientId?: string) => ClientAmounts[] \| Promise<ClientAmounts[]>` | Called once in each page's `load`. Returns `{ clientId, owedCents, unbilledCents }` for each client, or for the one client with a `clientId`. A client with no row shows a dash and is left out of the totals. |
| `sections` | `(client: Client) => ClientSection[] \| Promise<ClientSection[]>` | The cards the client page shows after the contacts. |
| `onSaved` | `(client: Client) => unknown` | Called after `saveClient`, `archiveClient` and `restoreClient` write a client, inside the same `db.tx()`. A throw undoes the write. |

A `ClientSection` is the object in the example below, with the optional
`href` and `hrefLabel` of a link in the card's header. The first cell of a
row links to the row's `href`, and `empty` is shown when `rows` is empty.

With `@elements/work-tasks` installed, `amounts` gives each client the value
of its unbilled time and `sections` adds a card of the client's projects.
`owedCents` is what the client owes on invoices.

```ts setup/packages.ts
import * as workClients from "@elements/work-clients";
import * as workTasks from "@elements/work-tasks";

workClients.configure({}, {
  authorize: () => true,
  amounts: () => {
    return workTasks.unbilledByClient().map((unbilled) => {
      return { clientId: unbilled.clientId, owedCents: 0, unbilledCents: unbilled.amountCents };
    });
  },
  sections: (client) => [
    {
      title: "Projects",
      columns: [{ label: "Project" }, { label: "Open tasks", align: "end" }],
      rows: workTasks.listProjects({ clientId: client.id }).map((project) => {
        return { href: `/projects/${project.id}`, cells: [project.name, String(project.openTaskCount)] };
      }),
      empty: "No projects.",
    },
  ],
});
```

## Pages

Each import path starts with `@elements/work-clients/pages/`. The folder
exports `load` (default), the data type and the links type, and `/template`
exports the tag.

| Folder | Tag | Data type | Links | Reads |
|---|---|---|---|---|
| `clients` | `<Clients>` | `ClientsData` | `client: (id: string) => string` | The query's `status` (`active`, the default, `archived` or `all`), `q` and `page`, 50 clients a page. |
| `client` | `<Client>` | `ClientData` | `clients: string` | `params.id`, a UUID. Throws a `NotFoundError` when no client has the id. |

The client page draws the template's default slot after the cards of
`sections`.

## Configuration

`configure(opts?: WorkClientsOptions, hooks?: WorkClientsHooks): void`

| Option | Type | Default | Meaning |
|---|---|---|---|
| `currency` | `string` | `"USD"` | The ISO 4217 code of every rate and amount the pages show. |

The app's section is `workClients: { currency: "USD" }`, passed as
`config.workClients`.

## Permissions

| `WorkClientsAction` | Guards |
|---|---|
| `Read` | The `load` of each page. |
| `Manage` | `saveClient`, `archiveClient`, `restoreClient`, `saveContact`, `deleteContact`. Without it the templates leave out the buttons that add or change a client or a contact. |
| `ReadAmounts` | No function. Each page's `load` asks for it after `Read`. Without it each client's `defaultRateCents` is 0, the `amounts` hook is not called and the templates draw no rate and no amount. |

A person who may `Manage` sets a client's rate, so every role with `Manage`
needs `ReadAmounts`. The functions under Exports that are not `@rpc`
functions do not call `authorize`.

## Tables

Schema `workClients`. Every table has `id`, `createdAt` and `updatedAt`.

| Table | Columns |
|---|---|
| `clients` | `name` (not empty, unique without regard to case), `billingEmail`, `addressLine1`, `addressLine2`, `city`, `region`, `postalCode`, `country` (each text or null, never `''`), `defaultRateCents` (`bigint`, 0 or more, the hourly rate), `paymentTermsDays` (`integer`, 0 to 365, default 30), `status` (default `active`), `userId` (`uuid` or null, unique where it is not null, no foreign key). |
| `contacts` | `clientId` (a foreign key to `clients`, deleted with the client), `name` (not empty), `title`, `email`, `phone` (each text or null, never `''`), `isPrimary` (default false). A client has one primary contact at most. |
## Enums

| Postgres type | TypeScript enum | Values |
|---|---|---|
| `workClients.clientStatus` | `ClientStatus` | `active`, `archived` |

## Tests

`elements test` runs the package's tests.
