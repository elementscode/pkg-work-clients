# @elements/work-clients

The clients, or customers, of a service business: the companies and people
it works for. The package adds
clients, each with a billing address, an hourly rate and payment terms, the
contacts of each client, a page that lists the clients and a page for one
client. Money is an integer number of cents.

## Integration

### Install

```bash Terminal
elements install @elements/work-clients
```

### Config Keys

No key must be set. The one key, `currency`, has a working default and is
listed under Configuration.

### Setup

```ts setup/packages.ts
import * as workClients from "@elements/work-clients";

workClients.configure({}, {
  authorize: () => true,
});
```

`authorize` returns `true` to allow an action. This one allows every visitor
to read and change clients.

### Routes

These two pages work by themselves: the clients page and the page of one
client. A client's id is a UUID.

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
import "#app/shared/styles/page.css";
import type { ClientsData } from "@elements/work-clients/pages/clients";
import { Clients } from "@elements/work-clients/pages/clients/template";

<html lang="en" (data: ClientsData)>
  <head>
    <title>{data.title}</title>
  </head>
  <body>
    <Clients {data} links={{ client: (id) => `/clients/${id}` }} />
  </body>
</html>
```

```ts app/pages/client/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/work-clients/pages/client";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html({ data: load(req, res) });
}
```

```ehtml app/pages/client/template.ehtml
import "#app/shared/styles/page.css";
import type { ClientData } from "@elements/work-clients/pages/client";
import { Client } from "@elements/work-clients/pages/client/template";

<html lang="en" (data: ClientData)>
  <head>
    <title>{data.title}</title>
  </head>
  <body>
    <Client {data} links={{ clients: "/clients" }} />
  </body>
</html>
```

The package has no other page, and neither links type has a member that
accepts `null`.

### Menu

| Path | Label | Icon |
|---|---|---|
| `/clients` | Clients | `user` |

### Hooks

`authorize` is the one hook the package needs. With `@elements/work-tasks`
installed, `amounts` gives each client the value of its unbilled time, and
`sections` adds a card of the client's projects to the client page. The app
writes each `href` with its own routes:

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

`owedCents` is what the client owes on invoices, which an app reads from its
invoices package. The package computes neither amount and makes no invoice:
with no `amounts` hook each page shows a dash for both.

`elements scaffold show services` describes the services scaffold, which uses
this package in `setup/packages.ts` and
`app/pages/clients/list/template.ehtml`.

## Exports

Each function is exported from `@elements/work-clients`. The first five are
`@rpc` functions.

| Function | What it does |
|---|---|
| `saveClient(input: NewClient): Client` | Adds a client, or with `input.id`, changes that client. A `NewClient` is `{ name: "North Mill", defaultRateCents: 15000 }` with the optional `id`, `billingEmail`, `addressLine1`, `addressLine2`, `city`, `region`, `postalCode`, `country`, `paymentTermsDays` and `userId`. It trims text and stores empty text as null. It throws a `ValidationError` with a message for each wrong field. |
| `archiveClient(id: string): Client` | Sets the client's status to `archived`. It deletes nothing, and the package has no function that deletes a client. |
| `restoreClient(id: string): Client` | Sets the client's status to `active`. |
| `saveContact(input: NewContact): Contact` | Adds a contact to a client, or with `input.id`, changes that contact. A `NewContact` is `{ clientId, name: "Ana Ruiz" }` with the optional `id`, `title`, `email`, `phone` and `isPrimary`. A contact saved with `isPrimary: true` becomes the client's one primary contact. |
| `deleteContact(id: string): void` | Deletes a contact. |
| `listClients(filter?: { status?: ClientStatus }): Client[]` | The clients by name, all of them or those with one status. |
| `listClientsPage(filter: { status?: ClientStatus; query?: string }, limit: number, offset: number): { clients: Client[]; total: number }` | One page of the clients by name: those with the status whose name holds `query`. `total` counts every client the filter matches. |
| `findClient(id: string): Client` | The client with the id. It throws a `NotFoundError` when no client has it. |
| `findClientByUserId(userId: string): Client \| null` | The client the user signs in as, or null. The package creates no user and sends no invitation: the app creates the user and saves its id as the client's `userId`. |
| `listContacts(clientId: string): Contact[]` | The client's contacts, the primary contact first, then by name. |
| `clientRateCents(clientId: string): number` | The client's `defaultRateCents`. |
| `clientOptions(): ClientOption[]` | The active clients by name, each as `{ id, name, defaultRateCents }`, for a select in another package's form. |

`@elements/work-clients/models` exports the types, the enums and these
functions, which also run in the browser.

| Function | What it returns |
|---|---|
| `addressLines(client): string[]` | The address as a letter prints it, one string per line. |
| `cityAndRegion(client): string` | `"Portland, OR"`. |
| `formatMoney(cents, currency?): string` | `"$1,250.00"`. |
| `formatRate(cents, currency?): string` | `"$150.00/hr"`. |
| `termsLabel(days): string` | `"Net 30"`, and `"Due on receipt"` for 0. |
| `clientsQuery(filter, query?, page?): string` | The query string of the clients page: `?status=all&q=north&page=3`. |
| `pageNumber(value): number`, `lastPage(total, pageSize): number` | The page a `?page=` value names, and the number of the last page of a list. |
| `findAmounts(amounts, clientId): ClientAmounts \| null` | One client's row, or null. |
| `amountsOf(amounts, clientId): ClientAmounts` | One client's row, or amounts of 0. |
| `totalAmounts(amounts): ClientAmounts` | The sum of every row. |
| `sortContacts(contacts): Contact[]` | The contacts with the primary contact first, then by name. |
| `withContact(contacts, saved): Contact[]` | The contacts with one saved contact replaced or added. |
| `toCents(dollars): number`, `toDollars(cents): number` | Integer cents from dollars, and dollars from cents. |

`@elements/work-clients/templates/client-facts` exports
`<ClientFacts client={client} />`: the client's name, address lines and
billing email, for another page such as an invoice.

## Hooks

Each hook may return a promise, and the package awaits it.

| Hook | Type | When the package calls it |
|---|---|---|
| `authorize` | `(action: WorkClientsAction) => boolean \| Promise<boolean>` | First in each page's `load` and in each `@rpc` function. `true` allows the action. Any other answer, and no hook, is a `ForbiddenError`. An error the hook throws, such as `AuthError`, is thrown on unchanged. |
| `amounts` | `(clientId?: string) => ClientAmounts[] \| Promise<ClientAmounts[]>` | In each page's `load`, once. It returns `{ clientId, owedCents, unbilledCents }` for each client, or for the one client with a `clientId`. A client with no row shows a dash for Unbilled and Owes and is left out of the totals. With no hook, every amount is a dash. |
| `sections` | `(client: Client) => ClientSection[] \| Promise<ClientSection[]>` | In the client page's `load`. It returns the cards the page shows after the contacts, in order. |
| `onSaved` | `(client: Client) => unknown` | After `saveClient`, `archiveClient` and `restoreClient` write a client, inside the same `db.tx()`. A throw in the hook undoes the write. |

```ts
interface ClientSection {
  title: string;
  href?: string;          // a link in the card's header
  hrefLabel?: string;     // the link's text, "View all" when left out
  columns: { label: string; align?: "start" | "end" }[];
  rows: { href?: string; cells: string[] }[];
  empty: string;          // shown when rows is empty
}
```

The first cell of a row that has an `href` is a link to it.

`sections` and `onSaved` are given a `Client`:

```ts
interface Client {
  id: string;                   // a UUID
  createdAt: Date;
  updatedAt: Date;
  name: string;
  billingEmail: string | null;  // addressLine1, addressLine2, city, region,
                                // postalCode and country are string | null too
  defaultRateCents: number;     // the hourly rate in cents
  paymentTermsDays: number;
  status: ClientStatus;
  userId: string | null;        // the user the client signs in as
}
```

The package's test `src/readme.test.ts` compiles and runs this `onSaved`
hook:

```ts setup/packages.ts
const saved: string[] = [];

workClients.configure(config.workClients, {
  authorize: () => true,

  onSaved: (client) => {
    saved.push(`${client.name} is ${client.status}`);
  },
});
```

## Pages

Each template takes `data`, which the page's `load(req, res)` returns, and
`links`.

| Folder | Tag | Data type | Links type | What `load` checks and reads |
|---|---|---|---|---|
| `clients` | `<Clients>` | `ClientsData` | `ClientsLinks`: `client: (id: string) => string` | `Read`. The query's `status` (`active`, the default, `archived` or `all`), `q` (text a client's name holds) and `page`. |
| `client` | `<Client>` | `ClientData` | `ClientLinks`: `clients: string` | `Read`. `req.params.id`. Throws a `NotFoundError` when no client has the id. |

The clients page reads 50 clients a page, by name, and opens a client's page
after the client is added. Its last row is the totals of every client the
status and the search match. The client page shows the client's four figures
(Owes, Unbilled, Hourly rate, Payment terms), the billing email and address,
the contacts, then each card the `sections` hook returned, then the
template's default slot.

## Configuration

`configure(opts?: WorkClientsOptions, hooks?: WorkClientsHooks): void`

| Option | Type | Default | What it sets |
|---|---|---|---|
| `currency` | `string` | `"USD"` | The ISO 4217 code of every rate and amount the pages show. |

The app's section is `workClients: { currency: "USD" }`, passed as
`config.workClients`.

## Permissions

| `WorkClientsAction` | Functions it guards |
|---|---|
| `Read` | The `load` of the `clients` page and of the `client` page. |
| `Manage` | `saveClient`, `archiveClient`, `restoreClient`, `saveContact`, `deleteContact`. |
| `ReadAmounts` | No function. Each page's `load` asks the hook for it after `Read`. |

For a person without `ReadAmounts`, the page loads with no rate and no
amount: each client's `defaultRateCents` is 0, the `amounts` hook is not
called, and the templates draw no rate, unbilled or owes column and none of
the client page's four figures. For a person without `Manage`, the templates
leave out the buttons that add or change a client or a contact. A person who
may `Manage` sets a client's rate, so every role with `Manage` needs
`ReadAmounts`.

`listClients`, `listClientsPage`, `findClient`, `findClientByUserId`,
`listContacts`, `clientRateCents` and `clientOptions` do not call
`authorize`.

## Tables

Schema `workClients`. Every table has `id`, `createdAt` and `updatedAt`.

| Table | Columns |
|---|---|
| `clients` | `name` (not empty, unique without regard to case), `billingEmail`, `addressLine1`, `addressLine2`, `city`, `region`, `postalCode`, `country` (each text or null, never `''`), `defaultRateCents` (`bigint`, 0 or more), `paymentTermsDays` (`integer`, 0 to 365, default 30), `status` (default `active`), `userId` (`uuid` or null, unique where it is not null). |
| `contacts` | `clientId` (a foreign key to `clients`, deleted with the client), `name` (not empty), `title`, `email`, `phone` (each text or null, never `''`), `isPrimary` (default false). A client has one primary contact at most. |

`defaultRateCents` is the hourly rate billed when a task and its project name
no rate. `userId` is the id of the user a client signs in as, with no foreign
key.

## Enums

| Postgres type | TypeScript enum | Values |
|---|---|---|
| `workClients.clientStatus` | `ClientStatus` | `active`, `archived` |

`ClientFilter` (`active`, `archived`, `all`) is the value of the clients
page's `?status=`. It is not a column.

## Tests

`elements test` runs the package's tests.
