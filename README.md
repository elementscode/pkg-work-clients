# @elements/work-clients

The companies and people a service business works for, for an Elements app.
The package adds clients, each with a billing address, an hourly rate and
payment terms, the contacts of each client, a page that lists the clients and
a page for one client. Money is stored as an integer number of cents.

The package imports `@elements/app` and `@elements/ui` and no other catalog
package. The app passes what a client owes, the value of its unbilled work
and the client's projects and invoices to the package through hooks.

## Tables

The tables are in the `workClients` Postgres schema. The build applies the
migration in `src/migrations/` when the app installs the package.

Every table has `id`, `createdAt` and `updatedAt`. A trigger sets `updatedAt`
on every update.

| Table | Columns |
|---|---|
| `workClients.clients` | `name` (not empty, unique without regard to case), `billingEmail`, `addressLine1`, `addressLine2`, `city`, `region`, `postalCode`, `country` (each text or null, never `''`), `defaultRateCents` (`bigint`, 0 or more), `paymentTermsDays` (`integer`, 0 to 365, default 30), `status` (`workClients.clientStatus`, default `active`), `userId` (`uuid` or null, unique where it is not null). |
| `workClients.contacts` | `clientId` (a foreign key to `workClients.clients`, deleted with the client), `name` (not empty), `title`, `email`, `phone` (each text or null, never `''`), `isPrimary` (default false). A client has one primary contact at most. |

`defaultRateCents` is the hourly rate billed when a task and its project name
no rate. `userId` is the `identity.users.id` of a client who can sign in. That
row belongs to another package, so the column has no foreign key.

| Postgres type | TypeScript `enum` | Values |
|---|---|---|
| `workClients.clientStatus` | `ClientStatus` | `active`, `archived` |

`ClientFilter` (`active`, `archived`, `all`) is the value of the clients
page's `?status=`. It is not a column.

## Configure

Call `configure` in the app's `setup/packages.ts`, which the web server, the
job worker and tests all run.

```ts
function configure(opts?: WorkClientsOptions, hooks?: WorkClientsHooks): void;

interface WorkClientsOptions {
  path?: string;      // default "/clients"
  currency?: string;  // default "USD"
}

interface WorkClientsHooks {
  authorize?: (action: WorkClientsAction) => boolean | Promise<boolean>;
  amounts?: (clientId?: string) => ClientAmounts[] | Promise<ClientAmounts[]>;
  sections?: (client: Client) => ClientSection[] | Promise<ClientSection[]>;
  onSaved?: (client: Client) => unknown;
}
```

| Option | What it sets |
|---|---|
| `path` | The path the app routes the clients page at. Every link in the two pages starts with it, and the page of one client is at `<path>/<id>`. |
| `currency` | The ISO 4217 code of every rate and amount the pages show. |

| Hook | When the package calls it |
|---|---|
| `authorize` | First in each page's `load` and in each `@rpc` function, with the action the function performs. The hook must return `true` to allow the action. The package waits for a promise the hook returns, and throws a `ForbiddenError` for any other answer: `false`, nothing, or no hook. The hook may also throw to refuse, such as an `AuthError` that sends a signed-out person to sign in, and the package throws that error on unchanged. |
| `amounts` | In each page's `load`, once. With no argument it returns one row for each client. With a `clientId` it returns that client's one row. For a client with no row, both pages show a dash for Unbilled and Owes, and the clients page leaves that client out of the totals. A hook can return `[]` for a person who may not see money, and every amount is then a dash. A row with 0 shows `$0.00`. With no hook, every amount is a dash. |
| `sections` | In the client page's `load`, with the client. It returns the cards the page shows after the contacts, in order. |
| `onSaved` | After `saveClient`, `archiveClient` and `restoreClient` write a client, inside the same `db.tx()`, with the written row. A throw in the hook rolls the write back. |

```ts
interface ClientAmounts {
  clientId: string;
  owedCents: number;      // what the client owes on invoices
  unbilledCents: number;  // the value of its work not yet on an invoice
}

interface ClientSection {
  title: string;
  href?: string;          // a link in the card's header
  hrefLabel?: string;     // the link's text, "View all" when left out
  columns: { label: string; align?: "start" | "end" }[];
  rows: { href?: string; cells: string[] }[];
  empty: string;          // shown when rows is empty
}
```

The page draws each section as a card with a table. The first cell of a row
that has an `href` is a link to it. The package uses a section's hrefs as
given and does not put `path` before them.

The package waits for every hook. A hook can be an `async` function that
reads the app's database.

## Actions

| `WorkClientsAction` | Functions it guards |
|---|---|
| `Read` | The `load` of the `clients` page and of the `client` page. |
| `Manage` | `saveClient`, `archiveClient`, `restoreClient`, `saveContact`, `deleteContact`. |
| `ReadAmounts` | No function. Each page's `load` asks the hook for it after `Read`. |

`ReadAmounts` is seeing hourly rates, what a client owes and the value of its
unbilled work. When the hook does not return `true` for it, or throws a
`ForbiddenError`, the page still loads, and its data holds no rate and no amount: each client's
`defaultRateCents` is 0, `amounts` is empty (or `null` on the client page),
the `amounts` hook is not called, and `canReadAmounts` is `false`, so the
templates draw no rate, unbilled or owes column and none of the client page's four cards. Each `load` asks for
`Manage` the same way and returns `canManage`, and the templates leave out the
buttons that add or change a client or a contact when it is `false`. The
package waits for a promise the hook returns before it decides. A person who
may `Manage` sets a client's rate in the form, so give `ReadAmounts` to every
role that has `Manage`. An app's `sections` hook decides for itself which
sections a person sees.

`listClients`, `listClientsPage`, `findClient`, `findClientByUserId`,
`listContacts`, `clientRateCents` and `clientOptions` do not call `authorize`. An app calls
them from its hooks and its jobs, where no person is signed in.

## Functions

Each function is exported from `@elements/work-clients`. The first five are
`@rpc` functions. The others carry the `@server` build tag.

| Function | What it does |
|---|---|
| `saveClient(input: NewClient): Client` | Adds a client, or with `input.id`, changes that client. It trims text and stores empty text as null. It throws a `ValidationError` with a message for each wrong field: a missing name, a name another client has, a billing email with no `@`, a rate that is not an integer of 0 or more cents, terms outside 0 to 365 days. `paymentTermsDays` and `userId` left out keep the client's values. |
| `archiveClient(id: string): Client` | Sets the client's status to `archived`. |
| `restoreClient(id: string): Client` | Sets the client's status to `active`. |
| `saveContact(input: NewContact): Contact` | Adds a contact to a client, or with `input.id`, changes that contact. A contact saved with `isPrimary: true` becomes the client's one primary contact in the same database transaction. |
| `deleteContact(id: string): void` | Deletes a contact. |
| `listClients(filter?: { status?: ClientStatus }): Client[]` | The clients by name, all of them or those with one status. |
| `listClientsPage(filter: { status?: ClientStatus; query?: string }, limit: number, offset: number): { clients: Client[]; total: number }` | One page of the clients by name: those with the status whose name holds `query`, whatever its capitals. `total` is the count of every client the filter matches. |
| `findClient(id: string): Client` | The client with the id. It throws a `NotFoundError` when no client has it. |
| `findClientByUserId(userId: string): Client \| null` | The client the user signs in as, or null. |
| `listContacts(clientId: string): Contact[]` | The client's contacts, the primary contact first, then by name. |
| `clientRateCents(clientId: string): number` | The client's `defaultRateCents`. |
| `clientOptions(): ClientOption[]` | The active clients by name, each as `{ id, name, defaultRateCents }`, for a select in another package's form. |

`@elements/work-clients/models` exports the types, the enums and these
functions, which also run in the browser.

| Function | What it returns |
|---|---|
| `addressLines(client): string[]` | The address as a letter prints it, one string per line, without the lines the client has no text for. |
| `cityAndRegion(client): string` | `"Portland, OR"`. |
| `formatMoney(cents, currency?): string` | `"$1,250.00"`. |
| `formatRate(cents, currency?): string` | `"$150.00/hr"`. |
| `termsLabel(days): string` | `"Net 30"`, and `"Due on receipt"` for 0. |
| `clientUrl(id, path?): string` | The path of one client's page. |
| `clientsUrl(filter, path?, query?, page?): string` | The path of the clients page with a filter, a search and a page: `/clients?status=all&q=north&page=3`. |
| `pageNumber(value): number`, `lastPage(total, pageSize): number` | The page a `?page=` value names, and the number of the last page of a list. |
| `findAmounts(amounts, clientId): ClientAmounts \| null` | One client's row, or null when the list has none for the client. |
| `amountsOf(amounts, clientId): ClientAmounts` | One client's row, or amounts of 0. |
| `totalAmounts(amounts): ClientAmounts` | The sum of every row. |
| `sortContacts(contacts): Contact[]` | The contacts with the primary contact first, then by name. |
| `withContact(contacts, saved): Contact[]` | The contacts with one saved contact replaced or added. |
| `toCents(dollars): number`, `toDollars(cents): number` | Integer cents from dollars, and dollars from cents. |

## Pages

Each page is a folder under `src/pages/`. `index.ts` exports the data type and
a default `load(req, res)`. `template.ehtml` exports one template that takes
the data in its `data` attribute. The app writes the route and the `<html>`
page around it.

| Folder | Tag | Data type | Route path | Menu label | Icon | What `load` checks and reads |
|---|---|---|---|---|---|---|
| `clients` | `<Clients>` | `ClientsData` | `/clients` | Clients | `user` | `authorize(Read)`. It reads `?status=` from the query (`active`, the default, `archived` or `all`), `?q=` (text a client's name holds) and `?page=`. |
| `client` | `<Client>` | `ClientData` | `/clients/:id` | none | none | `authorize(Read)`. It reads `req.params.id` and throws a `NotFoundError` when no client has the id. |

The heading of the clients page is `data.title`, which `load` returns as
"Clients". An app that names the page differently in its menu sets
`data.title` to the menu's label before it renders the template. The heading
of the client page is the client's name.

The clients page reads one page of 50 clients from the database, by name. A
page number past the last page shows the last page. The search, the status
and the page are in the URL. The table lists each client with its city,
hourly rate, terms, unbilled work, what it owes and its status.
`ClientsData.amounts` holds the hook's row for each client on the page that
has one. `ClientsData.totals` is the sum of the hook's rows for every client
the status and the search match, on every page together, and the last row of
the table shows it. `ClientData.amounts` is the client's row or null. The
Add client button opens a dialog, and a saved client opens on its own page.

The client page shows the client's name and status with a link back to the
clients page, Edit and Archive, four figures (Owes, Unbilled, Hourly rate,
Payment terms), the billing email and address, the contacts with add, edit
and remove, and then each card the `sections` hook returned. The template has
a default slot, which the page draws after the sections.

The pages are built from the `@elements/ui` page templates: `PageHeader`,
`TableFrame` with a `ToolbarForm`, `DetailList`, and `FormSection` with
`FormRow` in the two dialogs. Each stylesheet starts with the layer order of
`@elements/ui`, so the app's page can import its own stylesheet before or
after the package's template.

`@elements/work-clients/templates/client-facts` exports
`<ClientFacts client={client} />`: the client's name, address lines and
billing email, for another page such as an invoice.

## Wiring in an app

```jsoc
// config.jsoc
package: {
  dependencies: {
    "@elements/work-clients": "^0.1.0",
  },
},

workClients: {
  path: "/clients",
  currency: "USD",
},
```

```ts
// setup/packages.ts
import config from "#config";
import * as workClients from "@elements/work-clients";
import { WorkClientsAction } from "@elements/work-clients";
import { requireRole } from "#app/shared/guard";
import { invoiceRows, owedCents, projectRows, unbilledCents } from "#app/shared/work";

workClients.configure(config.workClients, {
  // Returns true to allow the action. requireRole throws when the signed-in
  // person does not have the role.
  authorize: (action) => {
    switch (action) {
      case WorkClientsAction.Read:
        requireRole("staff");

        return true;

      case WorkClientsAction.Manage:
      case WorkClientsAction.ReadAmounts:
        requireRole("admin");

        return true;
    }
  },

  // One row for each client, or the one row of the client asked for.
  amounts: (clientId) => {
    const clients = clientId ? [workClients.findClient(clientId)] : workClients.listClients();

    return clients.map((client) => ({
      clientId: client.id,
      owedCents: owedCents(client.id),
      unbilledCents: unbilledCents(client.id),
    }));
  },

  sections: (client) => [
    {
      title: "Projects",
      href: `/projects?client=${client.id}`,
      hrefLabel: "All projects",
      columns: [
        { label: "Project" },
        { label: "Budget", align: "end" },
      ],
      rows: projectRows(client.id),
      empty: "No projects yet.",
    },
    {
      title: "Invoices",
      href: `/invoices?client=${client.id}`,
      columns: [
        { label: "Invoice" },
        { label: "Due" },
        { label: "Total", align: "end" },
      ],
      rows: invoiceRows(client.id),
      empty: "No invoices yet.",
    },
  ],
});
```

`requireRole`, `owedCents`, `unbilledCents`, `projectRows` and `invoiceRows`
are the app's own functions. `projectRows` and `invoiceRows` return
`{ href?: string; cells: string[] }[]`.

```ts
// index.ts
import clients from "#app/pages/clients";
import client from "#app/pages/client";

app.route("/clients", clients);
app.route("/clients/:id", client);
```

```ts
// app/pages/client/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/work-clients/pages/client";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html({
    data: load(req, res),
  });
}
```

```ehtml
// app/pages/client/template.ehtml
import type { ClientData } from "@elements/work-clients/pages/client";
import { Client } from "@elements/work-clients/pages/client/template";
import { SiteLayout } from "#app/shared/templates/site-layout";

<html lang="en" (
  data: ClientData,
)>
  <head>
    <title>{data.title}</title>
  </head>
  <body>
    <SiteLayout active="clients">
      <Client {data} />
    </SiteLayout>
  </body>
</html>
```

The clients page is wired the same way, with `pages/clients`, `ClientsData`
and `<Clients {data} />`.
