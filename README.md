![The companies page: each client's city, primary person, owner, status and the day it was added, with search, filters, import and export.](.github/work-clients.png)

# @elements/work-clients

The companies a business works for or sells to, and the people at each
company. A service business calls them clients and contacts, and a sales team
calls them companies and people: an app chooses the words. Each client has a
lifecycle (lead, prospect, customer, former), an owner, a billing address, an
hourly rate, payment terms, a note and contacts. The package adds five pages:
the clients, one client, every contact, one contact, and an import from a CSV
file. Money is an integer number of cents.

Install [Elements](https://elements.dev), then add this package to your app:

```bash Terminal
elements install @elements/work-clients
```

Or tell your agent to add `@elements/work-clients` to your app.

## Integration

### Install

```bash Terminal
elements install @elements/work-clients
```

### Config Keys

No key must be set. The one key, `currency`, is under Configuration.

### Setup

```ts setup/packages.ts
import * as auth from "@elements/auth";
import * as workClients from "@elements/work-clients";
import { WorkClientsAction } from "@elements/work-clients/models";

workClients.configure({}, {
  currentUserId: () => auth.currentUser()?.id ?? null,

  authorize: (action) => {
    switch (action) {
      case WorkClientsAction.CreateLead:
        return true;

      case WorkClientsAction.Read:
      case WorkClientsAction.Manage:
      case WorkClientsAction.ReadAmounts:
      case WorkClientsAction.Export:
      case WorkClientsAction.Import:
        auth.requireRoles(["staff"]);

        return true;

      default:
        return false;
    }
  },
});
```

`authorize` and `currentUserId` are required. This `authorize` allows a
signed-in user whose row in `auth.users` has the `staff` role, and allows
`CreateLead` to every visitor, which an app's public enquiry form needs. The
package refuses every other action for a person who is not signed in before
it asks the hook.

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
    <Clients {data} links={{ client: (id) => `/clients/${id}`, import: null }} />
  </body>
</html>
```

```css app/pages/clients/style.css
@import "#app/shared/styles/page.css";
```

Each other page is the same three files, with the folder, the tag, the data
type and the `links` that Pages lists for it.

A page says "Clients" and "Contacts", and shows the hourly rate and the
payment terms. An app that sells to companies passes other words and turns
billing off, as the third argument of each page's `load`:

```ts app/pages/companies/index.ts
import { COMPANY_WORDS } from "@elements/work-clients/models";

return new html({ data: load(req, res, { words: COMPANY_WORDS, billing: false }) });
```

The pages then say "Companies" and "People", and have no rate, terms or
amounts. `words` is any `{ area, client, clients, contact, contacts }` in
lower case.

### Menu

| Path | Label | Icon |
|---|---|---|
| `/clients` | Clients | `user` |
| `/contacts` | Contacts | `user` |

### Hooks

Every hook but `authorize` and `currentUserId` is optional: see Hooks. With no `users` hook a
page shows no owner, and with no `amounts` hook it shows a dash for Unbilled
and Owes. The package computes no amount and makes no invoice.

Another package's hooks read names from this package in one query for any
number of ids, and search for a picker:

```ts setup/packages.ts
companies: (query) => {
  return query.ids ? workClients.clientsByIds(query.ids) : workClients.searchClients(query.search ?? "");
},
```

### Sample Data

`elements run app/scripts/sample.ts` runs this file, and
`workClients.sample()` writes 60 companies and their people in development
only:

```ts app/scripts/sample.ts
import "../../setup";
import * as workClients from "@elements/work-clients";

async function main(): Promise<void> {
  console.log(workClients.sample());
  process.exit(0);
}

main();
```

## Exports

Each function is exported from `@elements/work-clients`. An `@rpc` function
asks the `authorize` hook for the action named.

| Function | Result | Access |
|---|---|---|
| `saveClient(input: NewClient): Client` | `@rpc`, Manage. Adds a client, or with `input.id`, changes that client. A `NewClient` is `{ name: "North Mill" }` with the optional `id`, `billingEmail`, `addressLine1`, `addressLine2`, `city`, `region`, `postalCode`, `country`, `defaultRateCents`, `paymentTermsDays`, `lifecycle`, `ownerUserId` and `note`. It takes those fields and no other from the browser. Throws a `ValidationError` with a message for each wrong field. | checks access itself |
| `archiveClient(id)`, `restoreClient(id): Client` | `@rpc`, Manage. Sets the client's status to `archived` or `active`. The package has no function that deletes a client. | checks access itself |
| `setLifecycle(id, lifecycle: ClientLifecycle): Client` | `@rpc`, Manage. | checks access itself |
| `setOwner(id, ownerUserId: string \| null): Client` | `@rpc`, Manage. The owner is the id of one of the app's users. | checks access itself |
| `markCustomer(id: string): Client` | Sets the client's lifecycle to `customer`. An app calls it when the client's first deal is won. For a client whose lifecycle is `customer` already it writes nothing and does not call `onSaved`. | the caller authorizes |
| `saveContact(input: NewContact): Contact` | `@rpc`, Manage. Adds a contact, or with `input.id`, changes that contact. A `NewContact` is `{ clientId, name: "Ana Ruiz" }` with the optional `id`, `title`, `email`, `phone` and `isPrimary`. A contact saved with `isPrimary: true` becomes the client's one primary contact. | checks access itself |
| `deleteContact(id: string): void` | `@rpc`, Manage. | checks access itself |
| `exportClients(request)`, `exportContacts(request): string` | `@rpc`, Export. The text of a CSV file of every client or contact that `{ filter?, query?, owner? }` lists. `importFile` reads both files. | checks access itself |
| `previewImport(file: File, request: ImportRequest): ImportPreview` | `@rpc`, Import. Reads a CSV file and returns its columns with the field each matches, its first rows, and the counts of what an import adds, already has and leaves out. Writes nothing. | checks access itself |
| `importFile(file: File, request: ImportRequest): ImportResult` | `@rpc`, Import. Adds each client the app does not have by name and each person it does not have by email, in one database transaction. | checks access itself |
| `createLead(input: NewLead): void` | Asks `authorize` for CreateLead. For an app's public form: `{ company?, name, email, note? }` adds a client with the `lead` lifecycle and the person as its primary contact, and calls `onLead`. It returns nothing. Every lead is a new client with its own contact, and a lead that has the name of a stored client or the email of a stored contact is named with the person's email after the company's name, with the stored client given to `onLead` as `match`. | checks access itself |
| `sample(options?): { companies: number; people: number }` | Sample data. `options` is `{ companies: 60, months: 12, owners: [], today }`, where `owners` are user ids and `today` is a day such as `"2026-12-24"`. A second call adds nothing. Throws a `ForbiddenError` on a deploy machine. | the caller authorizes |
| `listClients(filter?: { status?: ClientStatus }): Client[]` | The clients by name. | the caller authorizes |
| `listClientsPage(filter, limit, offset): { clients: Client[]; total: number }` | One page of the clients by name. `filter` is `{ status?, lifecycle?, query?, ownerUserId?, unowned? }`. | the caller authorizes |
| `listContactsPage(filter, limit, offset): { contacts: ContactRow[]; total: number }` | One page of the contacts of clients that are not archived, by name, each with `clientName`, `clientLifecycle` and `ownerUserId`. `filter` is `{ query?, ownerUserId?, unowned? }`. | the caller authorizes |
| `findClient(id): Client`, `findContact(id): Contact` | Throws a `NotFoundError` when no row has the id. | the caller authorizes |
| `findClientByUserId(userId: string): Client \| null` | The client the user signs in as. | the caller authorizes |
| `linkUser(clientId: string, userId: string \| null): Client` | Sets the user a client signs in as, or with `null` removes it. The app creates the user and calls it from server code, such as the code that invites a client's person. Throws a `ValidationError` for a user another client signs in as. Calls `onSaved`. | the caller authorizes |
| `listContacts(clientId: string): Contact[]` | The primary contact first, then by name. | the caller authorizes |
| `clientsByIds(ids: string[]): ClientSummary[]` | `{ id, name, city, region, status, lifecycle, ownerUserId }` for each id, in one query. | the caller authorizes |
| `contactsByIds(ids: string[]): ContactSummary[]` | `{ id, name, title, email, phone, clientId, clientName }` for each id, in one query. | the caller authorizes |
| `searchClients(text, limit?): ClientSummary[]` | The clients that are not archived whose name holds the text, 20 at most. | the caller authorizes |
| `searchContacts(text, { clientId?, limit? }): ContactSummary[]` | The contacts whose name or email holds the text. | the caller authorizes |
| `clientRateCents(clientId: string): number` | The client's `defaultRateCents`. | the caller authorizes |
| `clientOptions(): ClientOption[]` | The active clients by name, each `{ id, name, defaultRateCents }`. | the caller authorizes |

An import takes a file of 2 MB at most and refuses a larger one with a
sentence. The file's first row is its headings, and its fields are separated
by commas, semicolons or tabs. Each row is one client and, when the row names
a person, one contact. A client the app has keeps its values and gets the
file's new people, and `importFile` asks `authorize` for `Manage` about each
such client. A row with no client name, an email that is not one address, or
a status that is not a lifecycle is left out and returned in `problems`.

An email, in a form, a lead or a file, is one address of 254 characters at
most: one `@`, a dot after it, and no space, comma, semicolon, colon,
bracket, quote or control character. In an exported file a cell that, after
its leading spaces, starts with `=`, `+`, `-`, `@`, a tab or a carriage
return has a `'` in front of it.

`@elements/work-clients/models` exports the types, the enums, `CLIENT_WORDS`,
`COMPANY_WORDS` and functions that also run in the browser: `addressLines`,
`cityAndRegion`, `formatMoney`, `formatRate`, `termsLabel`, `shownRate` and
`shownTerms` (empty for no rate and for a lead's usual terms), `lifecycleLabel`,
`ownerName`, `clientsQuery`, `contactsQuery`, `pageNumber`, `lastPage`, `findAmounts`,
`amountsOf`, `totalAmounts`, `sortContacts`, `withContact`, `toCents` and `toDollars`.

`@elements/work-clients/templates/client-facts` exports
`<ClientFacts client={client} />`: the client's name, address lines and
billing email, for another page such as an invoice.
`@elements/work-clients/templates/client-badge` exports
`<ClientBadge status={client.status} lifecycle={client.lifecycle} />`.

## Hooks

Each hook may return a promise, and the package awaits it.

| Hook | Type | Meaning |
|---|---|---|
| `authorize` | `(action: WorkClientsAction, about: WorkClientsRequest) => boolean \| Promise<boolean>` | Called first in each page's `load` and each `@rpc` function. Only `true` allows the action. Any other answer, and no hook, is a `ForbiddenError`. An error the hook throws is thrown on unchanged. `about` is `{ userId, client }`: the current user's id from `currentUserId`, and the stored client, read by its id, for a request about one client or one of its contacts. For a client `saveClient` is about to add, `client` is that client as it would be stored, with the `ownerUserId` and `lifecycle` the person gave it and an `id` of `null`. `client` is `null` for a list, an export, an import and `createLead`. |
| `amounts` | `(clientId?: string) => ClientAmounts[] \| Promise<ClientAmounts[]>` | Returns `{ clientId, owedCents, unbilledCents }` for each client, or for the one client with a `clientId`. A client with no row shows a dash and is left out of the totals. |
| `sections` | `(client: Client) => ClientSection[] \| Promise<ClientSection[]>` | The cards the client page shows after the contacts. |
| `users` | `() => { id: string; name: string }[]` | The app's users who can own a client. With it the pages show an owner column, an owner filter and an owner select. |
| `currentUserId` | `() => string \| null` | The id of the signed-in user, or `null` for nobody. With `null`, and with no hook, the package throws an `AuthError` for every action but `CreateLead` and does not ask `authorize`. The user is also who "Mine" in the owner filter lists. |
| `onSaved` | `(client: Client) => unknown` | Called after a client is added or changed, by any function, inside the same `db.tx()`. A throw undoes the write. |
| `onLead` | `(lead: Lead) => unknown` | Called by `createLead`, inside its `db.tx()`. An app writes the note to its own timeline or sends an email. `lead` is `{ client, contact, created, note, match }`. `client` and `contact` are the new lead's own, and `created` is true. `match` is `{ client, contact }`, a stored client the lead may belong to, or `null`. |

This `authorize` lets a person change only the clients they own. `setOwner`,
and a `saveClient` that changes the owner, ask it twice: about the stored
client, then about the client with its new owner.

```ts setup/packages.ts
authorize: (action, about) => {
  switch (action) {
    case WorkClientsAction.CreateLead:
      return true;

    case WorkClientsAction.Manage:
      auth.requireRoles(["staff"]);

      return about.userId !== null && about.client?.ownerUserId === about.userId;

    case WorkClientsAction.Read:
    case WorkClientsAction.ReadAmounts:
    case WorkClientsAction.Export:
    case WorkClientsAction.Import:
      auth.requireRoles(["staff"]);

      return true;

    default:
      return false;
  }
},
```

A `ClientSection` is `{ title, href?, hrefLabel?, columns, rows, empty }`. A
column is `{ label, align? }` and a row is `{ href?, cells }`. With
`@elements/work-tasks` installed, `sections` adds a card of the client's
projects:

```ts setup/packages.ts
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
```

## Pages

Each import path starts with `@elements/work-clients/pages/`. The folder
exports `load(req, res, options?)` (default), the data type and the links
type, and `/template` exports the tag. The data type is the tag and `Data`.

| Folder | Tag | Links | Reads |
|---|---|---|---|
| `clients` | `<Clients>` | `client: (id) => string`, `import: string \| null` | The query's `status` (`active`, the default, `lead`, `prospect`, `customer`, `former`, `archived` or `all`), `q`, `owner` (a user's id, `me` or `none`) and `page`, 50 clients a page. |
| `client` | `<Client>` | `clients: string`, `contact: ((id) => string) \| null` | `params.id`. |
| `contacts` | `<Contacts>` | `contact: (id) => string`, `client: (id) => string`, `import: string \| null` | The query's `q`, `owner` and `page`, 50 contacts a page. |
| `contact` | `<Contact>` | `contacts: string`, `client: (id) => string`, `contact: (id) => string` | `params.id`. |
| `import` | `<Import>` | `clients: string`, `contacts: string \| null` | Nothing. |

A link that is `null` is a page the app does not have, and the button or the
link to that page is left out.

The `load` of `clients` and `contacts` also takes `{ defaultOwner }`: a user's
id, `"me"` or `"none"`. The owner filter starts on that owner when the address
names no owner, and the person can still choose any owner.

The client page and the contact page draw an app's own content in two named
slots, `activity` and `tasks`, in two columns of one height where the page is
wide enough, so the shorter one's content can be sticky, then the default slot:

```ehtml app/pages/client/template.ehtml
<Client {data} links={{ clients: "/clients", contact: (id) => `/contacts/${id}` }}>
  <Timeline slot="activity" subject={data.client.id} />
</Client>
```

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
| `Read` | The `load` of the clients, client, contacts and contact pages. |
| `Manage` | `saveClient`, `archiveClient`, `restoreClient`, `setLifecycle`, `setOwner`, `saveContact`, `deleteContact`. Without it the templates leave out each control that changes a client or a contact. |
| `ReadAmounts` | No function. A page's `load` asks for it after `Read`, and each `@rpc` function that returns a client asks for it after `Manage`. Without it each client's `defaultRateCents` is 0 in the page's data and in the function's reply, the `amounts` hook is not called, the templates draw no rate and no amount, and `saveClient` keeps the client's stored rate and payment terms. |
| `Export` | `exportClients`, `exportContacts`. Without it the pages have no Export button. |
| `Import` | The `load` of the import page, `previewImport`, `importFile`. |
| `CreateLead` | `createLead`. An app allows it for a visitor who is not signed in and allows that visitor nothing else. |

`createLead` keeps no count of calls. An app that limits how often a visitor
sends its form sets the limit in the route or the `@rpc` function that calls
`createLead`.

## Tables

Schema `workClients`. Every table has `id`, `createdAt` and `updatedAt`.

| Table | Columns |
|---|---|
| `clients` | `name` (not empty, unique without regard to case), `billingEmail`, `addressLine1`, `addressLine2`, `city`, `region`, `postalCode`, `country`, `note` (each text or null, never `''`), `defaultRateCents` (`bigint`, 0 or more, the hourly rate), `paymentTermsDays` (`integer`, 0 to 365, default 30), `status` (default `active`), `lifecycle` (default `customer`), `userId` (`uuid` or null, unique where it is not null, no foreign key), `ownerUserId` (`uuid` or null, no foreign key). |
| `contacts` | `clientId` (a foreign key to `clients`, deleted with the client), `name` (not empty), `title`, `email`, `phone` (each text or null, never `''`), `isPrimary` (default false). A client has one primary contact at most. |

## Values

| Column | TypeScript enum | Values |
|---|---|---|
| `clients.status` | `ClientStatus` | `active`, `archived` |
| `clients.lifecycle` | `ClientLifecycle` | `lead`, `prospect`, `customer`, `former` |

## Tests

`elements test` runs the package's tests.
