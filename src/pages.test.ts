import {
  ForbiddenError,
  NotFoundError,
  Request,
  Response,
  ValidationError,
  test,
  assert,
  equal,
  throws,
} from "@elements/app";
import { configure } from "./test-user";
import { blankClientForm, blankContactForm, clientFormOf, contactFormOf, toNewClient, toNewContact } from "./forms";
import {
  Client as ClientRow,
  ClientAmounts,
  ClientFilter,
  ClientLifecycle,
  ClientSection,
  ClientStatus,
  Contact,
  addressLines,
  amountsOf,
  cityAndRegion,
  findAmounts,
  clientsQuery,
  formatMoney,
  formatRate,
  shownRate,
  shownTerms,
  sortContacts,
  termsLabel,
  totalAmounts,
  withContact,
} from "./models";
import clientLoad, { ClientLinks } from "./pages/client";
import { Client } from "./pages/client/template";
import clientsLoad, { CLIENTS_PAGE_SIZE, ClientsLinks, parseFilter } from "./pages/clients";
import { Clients } from "./pages/clients/template";
import { archiveClient, saveClient, saveContact } from "./services";
import { ClientFacts } from "./templates/client-facts";

/* The client names in this file are in no other test file: see the note
   at the top of schema.test.ts. */
const NO_ID = "00000000-0000-4000-8000-000000000000";

const RESPONSE = {} as unknown as Response;

function request(params: Record<string, string>, query: Record<string, string> = {}): Request {
  return { params, query } as unknown as Request;
}

/* The links an app's page passes, with addresses no package code writes. */
const CLIENTS_LINKS: ClientsLinks = {
  client: (id) => `/x-client/${id}/view`,
  import: "/x-import-file",
};

const CLIENT_LINKS: ClientLinks = {
  clients: "/x-client-list",
  contact: (id) => `/x-person/${id}/view`,
};

/* Rendered HTML without the comments that mark where a value was written,
   so words a template joins from text and a value read as one text. */
function joined(page: string): string {
  return page.replace(/<!--\[-->|<!--\]-->/g, "");
}

/* Every href in rendered HTML, in the order written. */
function hrefs(page: string): string[] {
  return [...page.matchAll(/href=['"]([^'"]*)['"]/g)].map((match) => match[1]);
}

/* Every form action in rendered HTML, in the order written. */
function actions(page: string): string[] {
  return [...page.matchAll(/\baction=['"]([^'"]*)['"]/g)].map((match) => match[1]);
}

function northwind(): ClientRow {
  return saveClient({
    name: "Northgate Studio",
    billingEmail: "billing@northwind.example",
    addressLine1: "410 Alder St",
    addressLine2: "Suite 2",
    city: "Portland",
    region: "OR",
    postalCode: "97205",
    country: "United States",
    defaultRateCents: 15000,
    paymentTermsDays: 15,
  });
}

function contact(id: string, name: string, isPrimary: boolean): Contact {
  return {
    id,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    clientId: NO_ID,
    name,
    title: null,
    email: null,
    phone: null,
    isPrimary,
  };
}

const SECTIONS: ClientSection[] = [
  {
    title: "Projects",
    href: "/projects?client=1",
    hrefLabel: "All projects",
    columns: [{ label: "Project" }, { label: "Budget", align: "end" }],
    rows: [
      { href: "/projects/7", cells: ["Website rebuild", "$12,000.00"] },
      { cells: ["Retainer", "$12,000.00"] },
    ],
    empty: "No projects yet.",
  },
  {
    title: "Invoices",
    columns: [{ label: "Invoice" }],
    rows: [],
    empty: "No invoices yet. Bill the unbilled work to make one.",
  },
];

test("pages", () => {
  test("the clients load lists active clients by name, with no amounts when the app has no amounts hook", () => {
    configure({ currency: "EUR" },{ authorize: () => true });

    const studio = northwind();
    const alder = saveClient({ name: "Aspen Dental", defaultRateCents: 12000 });

    archiveClient(saveClient({ name: "Brook Legal", defaultRateCents: 0 }).id);

    const data = clientsLoad(request({}), RESPONSE);

    equal(data.title, "Clients");
    equal(data.currency, "EUR");
    equal(data.filter, ClientFilter.Active);
    equal(data.clients.map((client) => client.id), [alder.id, studio.id]);
    equal(data.hasAmounts, false);

    equal(data.amounts, []);
  });

  test("the clients load reads the filter from the query's status", () => {
    configure({}, { authorize: () => true });

    northwind();
    archiveClient(saveClient({ name: "Brook Legal", defaultRateCents: 0 }).id);

    const archived = clientsLoad(request({}, { status: "archived" }), RESPONSE);
    const all = clientsLoad(request({}, { status: "all" }), RESPONSE);
    const other = clientsLoad(request({}, { status: "paused" }), RESPONSE);

    equal(archived.filter, ClientFilter.Archived);
    equal(archived.clients.map((client) => client.name), ["Brook Legal"]);
    equal(all.filter, ClientFilter.All);
    equal(all.clients.map((client) => client.name), ["Brook Legal", "Northgate Studio"]);
    equal(other.filter, ClientFilter.Active);
    equal(other.clients.map((client) => client.name), ["Northgate Studio"]);
    equal(parseFilter(undefined), ClientFilter.Active);
    equal(parseFilter(["archived"]), ClientFilter.Active);
  });

  test("the clients load takes each client's amounts from the app's hook, and no row for a client it leaves out", () => {
    let asked = "never";

    configure({}, {
      authorize: () => true,
      amounts: (clientId?: string) => {
        asked = clientId ?? "every client";

        return [{ clientId: studio.id, owedCents: 250000, unbilledCents: 90000 }];
      },
    });

    const studio = northwind();
    const alder = saveClient({ name: "Aspen Dental", defaultRateCents: 12000 });
    const data = clientsLoad(request({}), RESPONSE);

    equal(asked, "every client");
    equal(data.hasAmounts, true);

    equal(data.clients.map((client) => client.id), [alder.id, studio.id]);
    equal(data.amounts, [{ clientId: studio.id, owedCents: 250000, unbilledCents: 90000 }]);
  });

  test("the clients page shows a dash for a client the hook gave no row, $0.00 for a row of 0, and totals the rows given", () => {
    configure({}, {
      authorize: () => true,
      amounts: () => [
        { clientId: studio.id, owedCents: 250000, unbilledCents: 0 },
        { clientId: "a client that is not listed", owedCents: 99900, unbilledCents: 99900 },
      ],
    });

    const studio = northwind();

    saveClient({ name: "Aspen Dental", defaultRateCents: 12000 });

    const page = new Clients({ links: CLIENTS_LINKS, data:clientsLoad(request({}), RESPONSE) }).toHtml();
    const alderRow = page.slice(page.indexOf("Aspen Dental"), page.indexOf("Northgate Studio"));
    const studioRow = page.slice(page.indexOf("Northgate Studio"), page.indexOf("Total"));
    const totalRow = page.slice(page.indexOf("Total"));

    equal(alderRow.split("–").length - 1, 3, "a dash for the city, the unbilled work and what is owed");
    assert(!alderRow.includes("$0.00"), "a client with no row shows no zero");
    assert(studioRow.includes("$0.00"), "a row of 0 unbilled shows $0.00");
    assert(studioRow.includes("$2,500.00"), "a row's owed amount is shown");
    assert(totalRow.includes("$2,500.00"), "the total is the one row given");
    assert(totalRow.includes("$0.00"), "the unbilled total is the one row's 0");
    assert(!page.includes("$999.00"), "a row for a client that is not listed is not counted");
  });

  test("the pages show a dash for every amount when the hook returns no rows", () => {
    configure({}, { authorize: () => true, amounts: () => [] });

    const studio = northwind();
    const list = clientsLoad(request({}), RESPONSE);
    const one = clientLoad(request({ id: studio.id }), RESPONSE);

    equal(list.hasAmounts, true);
    equal(list.amounts, []);
    equal(one.hasAmounts, true);
    equal(one.amounts, null);

    const listPage = new Clients({ links: CLIENTS_LINKS, data:list }).toHtml();
    const onePage = new Client({ links: CLIENT_LINKS, data:one }).toHtml();
    const totalRow = listPage.slice(listPage.indexOf("Total"));

    assert(!listPage.includes("$0.00"), "the list writes no amount as zero");
    equal(totalRow.split("–").length - 1, 2, "the totals row shows a dash for both amounts");
    assert(!onePage.includes("$0.00"), "the client page writes no amount as zero");
    equal(onePage.split("–").length - 1, 2, "the two amount cards show a dash");
    assert(onePage.includes("$150.00/hr"), "the hourly rate is still shown");
  });

  test("the client page shows $0.00 for a row of 0 from the hook", () => {
    configure({}, {
      authorize: () => true,
      amounts: (clientId?: string) => [{ clientId: clientId ?? "", owedCents: 0, unbilledCents: 0 }],
    });

    const one = clientLoad(request({ id: northwind().id }), RESPONSE);
    const page = new Client({ links: CLIENT_LINKS, data:one }).toHtml();

    equal(one.amounts?.owedCents, 0);
    equal(page.split("$0.00").length - 1, 2, "both amount cards show $0.00");
    assert(!page.includes("–"), "no dash is shown");
  });

  test("async amounts and sections hooks have their values in the loads and on the pages", () => {
    configure({},{
      authorize: async () => true,
      amounts: async (clientId?: string) => {
        await new Promise((done) => setTimeout(done, 20));

        return [{ clientId: clientId ?? studio.id, owedCents: 777700, unbilledCents: 33300 }];
      },
      sections: async () => {
        await new Promise((done) => setTimeout(done, 20));

        return SECTIONS;
      },
    });

    const studio = northwind();
    const list = clientsLoad(request({}), RESPONSE);
    const one = clientLoad(request({ id: studio.id }), RESPONSE);

    equal(list.hasAmounts, true);
    equal(list.amounts, [{ clientId: studio.id, owedCents: 777700, unbilledCents: 33300 }]);
    equal(one.amounts, { clientId: studio.id, owedCents: 777700, unbilledCents: 33300 });
    equal(one.sections, SECTIONS);

    const listPage = new Clients({ links: CLIENTS_LINKS, data:list }).toHtml();
    const onePage = new Client({ links: CLIENT_LINKS, data:one }).toHtml();

    assert(listPage.includes("$7,777.00"), "the list shows what the async hook said is owed");
    assert(listPage.includes("$333.00"), "the list shows the async hook's unbilled amount");
    assert(onePage.includes("$7,777.00"), "the client page shows what the async hook said is owed");
    assert(onePage.includes("Website rebuild"), "the client page shows the async hook's section rows");
  });

  test("the clients page links each client with the page's links and totals the amounts", () => {
    configure({},{
      authorize: () => true,
      amounts: () => [
        { clientId: studio.id, owedCents: 250000, unbilledCents: 90000 },
        { clientId: alder.id, owedCents: 50000, unbilledCents: 10050 },
      ],
    });

    const studio = northwind();
    const alder = saveClient({ name: "Aspen Dental", defaultRateCents: 12000, paymentTermsDays: 0 });
    const page = new Clients({ links: CLIENTS_LINKS, data:clientsLoad(request({}, { status: "all" }), RESPONSE) }).toHtml();

    assert(page.includes(">Clients</h1>"), "the page has its heading");
    assert(page.includes("2 clients"), "the header counts the clients");
    assert(page.includes(`href='/x-client/${studio.id}/view'`), "a client links to the address links.client gives");
    assert(page.includes(`href='/x-client/${alder.id}/view'`), "every client is linked");
    assert(page.indexOf("Aspen Dental") < page.indexOf("Northgate Studio"), "the rows are by name");
    assert(page.includes("Portland, OR"), "the city and region are shown");
    assert(page.includes("$150.00/hr"), "the hourly rate is shown");
    assert(page.includes("Net 15"), "the terms are shown");
    assert(page.includes("Due on receipt"), "terms of 0 days are named");
    assert(page.includes("$2,500.00"), "what a client owes is shown");
    assert(page.includes("$900.00"), "a client's unbilled work is shown");
    assert(page.includes("$3,000.00"), "what the clients owe is totalled");
    assert(page.includes("$1,000.50"), "the unbilled work is totalled");
    assert(joined(page).includes("Add client"), "the page has the add button");

    assert(page.includes("action='#work-clients-list'"), "the search form asks for the page it is on");
  });

  test("every link of the clients page is from links or is relative to the page it is on", () => {
    configure({}, { authorize: () => true });

    for (let at = 1; at <= CLIENTS_PAGE_SIZE + 2; at++) {
      saveClient({ name: `Client ${String(at).padStart(3, "0")}`, defaultRateCents: 0 });
    }

    const data = clientsLoad(request({}, { status: "all", q: "client" }), RESPONSE);
    const page = new Clients({ links: CLIENTS_LINKS, data }).toHtml();
    const fromLinks = data.clients.map((client) => `/x-client/${client.id}/view`);
    const others = hrefs(page).filter((href) => !fromLinks.includes(href) && href !== "/x-import-file");

    equal(fromLinks.filter((href) => !hrefs(page).includes(href)), [], "every client is linked");
    assert(others.length > 0, "the list has links to its other pages");
    equal(others.filter((href) => !href.startsWith("?")), [], "a link to another page of the list is a query");
    equal(actions(page), ["#work-clients-list"]);
  });

  test("every link of the client page is from links or from the app's sections hook", () => {
    configure({}, { authorize: () => true, sections: () => SECTIONS });

    const studio = northwind();
    const page = new Client({ links: CLIENT_LINKS, data: clientLoad(request({ id: studio.id }), RESPONSE) }).toHtml();

    equal(hrefs(page), [
      "/x-client-list",
      "mailto:billing@northwind.example",
      "/projects?client=1",
      "/projects/7",
    ]);

    equal(actions(page), []);
  });

  test("the clients load reads one page of clients, and a page past the last shows the last", () => {
    configure({},{ authorize: () => true });

    for (let at = 1; at <= CLIENTS_PAGE_SIZE + 2; at++) {
      saveClient({ name: `Client ${String(at).padStart(3, "0")}`, defaultRateCents: 0 });
    }

    const first = clientsLoad(request({}), RESPONSE);
    const second = clientsLoad(request({}, { page: "2" }), RESPONSE);
    const past = clientsLoad(request({}, { page: "9" }), RESPONSE);
    const word = clientsLoad(request({}, { page: "two" }), RESPONSE);

    equal(first.page, 1);
    equal(first.pageSize, CLIENTS_PAGE_SIZE);
    equal(first.total, CLIENTS_PAGE_SIZE + 2);
    equal(first.clients.length, CLIENTS_PAGE_SIZE);
    equal(first.clients[0].name, "Client 001");
    equal(second.page, 2);
    equal(second.clients.map((client) => client.name), ["Client 051", "Client 052"]);
    equal(past.page, 2);
    equal(past.clients.length, 2);
    equal(word.page, 1);

    const page = new Clients({ links: CLIENTS_LINKS, data:first }).toHtml();

    assert(page.includes(`${CLIENTS_PAGE_SIZE + 2} active clients`), "the count is of every page");
    assert(
      page.includes("href='?status=active&amp;page=2#work-clients-list'"),
      "the second page is linked with the status",
    );
  });

  test("the clients load searches names whatever their capitals, with the status", () => {
    configure({}, { authorize: () => true });

    northwind();
    saveClient({ name: "Aspen Dental", defaultRateCents: 0 });
    archiveClient(saveClient({ name: "North Coast Legal", defaultRateCents: 0 }).id);

    const active = clientsLoad(request({}, { q: " NORTH " }), RESPONSE);
    const all = clientsLoad(request({}, { q: "north", status: "all" }), RESPONSE);
    const none = clientsLoad(request({}, { q: "100%" }), RESPONSE);

    equal(active.query, "NORTH");
    equal(active.clients.map((client) => client.name), ["Northgate Studio"]);
    equal(active.total, 1);
    equal(all.clients.map((client) => client.name), ["North Coast Legal", "Northgate Studio"]);
    equal(none.total, 0);

    const page = new Clients({ links: CLIENTS_LINKS, data:none }).toHtml();

    assert(page.includes("No clients match"), "a search that matches no client says so");
    assert(!page.includes("No clients yet"), "it is not the empty state of a list with no clients");
    equal(clientsQuery(ClientFilter.All, "north", 3), "?status=all&q=north&page=3");
  });

  test("the totals are of every client the status and the search match, on every page", () => {
    const owing: string[] = [];

    configure({}, {
      authorize: () => true,
      amounts: () => owing.map((clientId) => ({ clientId, owedCents: 100, unbilledCents: 1 })),
    });

    for (let at = 1; at <= CLIENTS_PAGE_SIZE + 1; at++) {
      owing.push(saveClient({ name: `Client ${String(at).padStart(3, "0")}`, defaultRateCents: 0 }).id);
    }

    owing.push(archiveClient(saveClient({ name: "Old Client", defaultRateCents: 0 }).id).id);

    const second = clientsLoad(request({}, { page: "2" }), RESPONSE);
    const searched = clientsLoad(request({}, { q: "client 00" }), RESPONSE);
    const all = clientsLoad(request({}, { status: "all" }), RESPONSE);

    equal(second.amounts.length, 1, "the amounts are of the one client on the page");
    equal(second.totals, { clientId: "", owedCents: 100 * (CLIENTS_PAGE_SIZE + 1), unbilledCents: CLIENTS_PAGE_SIZE + 1 });
    equal(searched.totals, { clientId: "", owedCents: 900, unbilledCents: 9 });
    equal(all.totals?.owedCents, 100 * (CLIENTS_PAGE_SIZE + 2));
  });

  test("the clients page shows a dash for each amount when the app has no amounts hook", () => {
    configure({}, { authorize: () => true });

    saveClient({ name: "Aspen Dental", defaultRateCents: 12000 });

    const page = new Clients({ links: CLIENTS_LINKS, data:clientsLoad(request({}), RESPONSE) }).toHtml();

    assert(page.includes("1 active client"), "the header counts the one client");
    assert(page.includes("Unbilled"), "the unbilled column is kept");
    assert(page.includes("Owes"), "the owes column is kept");
    assert(!page.includes("$0.00"), "no amount is written as zero");
    assert(page.includes("–"), "a dash stands for each amount");
  });

  test("the clients page says what to do when there are no clients", () => {
    configure({}, { authorize: () => true });

    const none = new Clients({ links: CLIENTS_LINKS, data:clientsLoad(request({}), RESPONSE) }).toHtml();
    const archived = new Clients({ links: CLIENTS_LINKS, data:clientsLoad(request({}, { status: "archived" }), RESPONSE) }).toHtml();

    assert(none.includes("No clients yet"), "the empty state has its title");
    assert(none.includes("Add the first company or person you work for"), "the empty state says what to do");
    assert(!none.includes("<table"), "no table is drawn with no rows");
    assert(archived.includes("No archived clients"), "the archived filter has its own empty state");
  });

  test("the client load reads the id from the route and returns the client with its contacts", () => {
    configure({ currency: "EUR" },{ authorize: () => true });

    const studio = northwind();
    const ana = saveContact({ clientId: studio.id, name: "Ana Ruiz", isPrimary: true });
    const data = clientLoad(request({ id: studio.id }), RESPONSE);

    equal(data.title, "Northgate Studio");
    equal(data.currency, "EUR");
    equal(data.client, studio);
    equal(data.contacts, [ana]);
    equal(data.hasAmounts, false);
    equal(data.amounts, null);
    equal(data.sections, []);
  });

  test("the client load throws a not-found error for an id no client has, a word, and no id", () => {
    configure({}, { authorize: () => true });

    assert(throws(() => clientLoad(request({ id: NO_ID }), RESPONSE)) instanceof NotFoundError);
    assert(throws(() => clientLoad(request({ id: "northwind" }), RESPONSE)) instanceof NotFoundError);
    assert(throws(() => clientLoad(request({}), RESPONSE)) instanceof NotFoundError);
  });

  test("the client load is refused before it looks for the client", () => {
    configure();

    assert(throws(() => clientLoad(request({ id: NO_ID }), RESPONSE)) instanceof ForbiddenError);
  });

  test("the client load asks the app's hooks for that client's amounts and sections", () => {
    const asked: string[] = [];

    configure({}, {
      authorize: () => true,
      amounts: (clientId?: string) => {
        asked.push(`amounts ${clientId}`);

        return [{ clientId: clientId ?? "", owedCents: 250000, unbilledCents: 90000 }];
      },
      sections: (client: ClientRow) => {
        asked.push(`sections ${client.name}`);

        return SECTIONS;
      },
    });

    const studio = northwind();
    const data = clientLoad(request({ id: studio.id }), RESPONSE);

    equal(asked, [`amounts ${studio.id}`, "sections Northgate Studio"]);
    equal(data.hasAmounts, true);
    equal(data.amounts, { clientId: studio.id, owedCents: 250000, unbilledCents: 90000 });
    equal(data.sections, SECTIONS);
  });

  test("the client page shows the client, its contacts and each section the app added, in order", () => {
    configure({},{
      authorize: () => true,
      amounts: (clientId?: string) => [{ clientId: clientId ?? "", owedCents: 250000, unbilledCents: 90000 }],
      sections: () => SECTIONS,
    });

    const studio = northwind();

    saveContact({ clientId: studio.id, name: "Ben Okafor", email: "ben@northwind.example" });
    saveContact({ clientId: studio.id, name: "Ana Ruiz", title: "Operations manager", isPrimary: true });

    const page = new Client({ links: CLIENT_LINKS, data:clientLoad(request({ id: studio.id }), RESPONSE) }).toHtml();

    assert(page.includes(">Northgate Studio</h1>"), "the page is headed by the client's name");
    assert(joined(page).includes("Customer</span>"), "the status is shown");
    assert(page.includes("Archive"), "an active client can be archived");
    assert(page.includes("Edit"), "the client can be edited");
    assert(page.includes("$2,500.00"), "what the client owes is shown");
    assert(page.includes("$900.00"), "the unbilled work is shown");
    assert(page.includes("$150.00/hr"), "the hourly rate is shown");
    assert(page.includes("Net 15"), "the terms are shown");
    assert(page.includes("410 Alder St"), "the address is shown");
    assert(page.includes("Portland, OR 97205"), "the city line is shown");
    assert(page.includes("href='mailto:billing@northwind.example'"), "the billing email is a link");
    assert(page.includes("Primary"), "the primary contact is marked");
    assert(page.includes("Operations manager"), "a contact's title is shown");
    assert(page.indexOf("Ana Ruiz") < page.indexOf("Ben Okafor"), "the primary contact is first");
    assert(joined(page).includes("Add contact"), "a contact can be added");
    assert(page.includes("href='/projects?client=1'"), "a section's link is in its card");
    assert(page.includes("All projects"), "a section's link has its label");
    assert(page.includes("href='/projects/7'"), "a row with an href links its first cell");
    assert(page.includes("Retainer"), "a row with no href is shown");
    assert(page.includes("No invoices yet. Bill the unbilled work to make one."), "an empty section says so");
    assert(page.indexOf("Contacts") < page.indexOf("Projects"), "the sections come after the contacts");
    assert(page.indexOf("Projects") < page.indexOf("Invoices"), "the sections keep the app's order");

    equal(hrefs(page)[0], "/x-client-list", "the link back is links.clients");
  });

  test("the client page of an archived client with no hooks, no address and no contacts", () => {
    configure({}, { authorize: () => true });

    const alder = archiveClient(saveClient({ name: "Aspen Dental", defaultRateCents: 0 }).id);
    const page = new Client({ links: CLIENT_LINKS, data:clientLoad(request({ id: alder.id }), RESPONSE) }).toHtml();

    assert(page.includes("Archived"), "the status is shown");
    assert(page.includes("Restore"), "an archived client can be restored");
    assert(page.includes("No billing email"), "the missing billing email is named");
    assert(page.includes("No address"), "the missing address is named");
    assert(page.includes("No contacts yet"), "the missing contacts are named");
    assert(page.includes("–"), "a dash stands for each amount");
    assert(page.includes("No rate") && !page.includes("$0.00/hr"), "a rate of zero is no rate");
    equal(hrefs(page), ["/x-client-list"]);
  });

  test("ClientFacts shows the name, the address lines and the billing email", () => {
    configure({}, { authorize: () => true });

    const full = new ClientFacts({ client: northwind() }).toHtml();
    const bare = new ClientFacts({ client: saveClient({ name: "Aspen Dental", defaultRateCents: 0 }) }).toHtml();

    assert(full.includes("Northgate Studio"), "the name is shown");
    assert(full.indexOf("410 Alder St") < full.indexOf("Suite 2"), "the street lines are in order");
    assert(full.indexOf("Suite 2") < full.indexOf("Portland, OR 97205"), "the city line follows the street");
    assert(full.indexOf("Portland, OR 97205") < full.indexOf("United States"), "the country is last");
    assert(full.includes("billing@northwind.example"), "the billing email is shown");
    assert(bare.includes("Aspen Dental"), "a client with no address still has its name");
    assert(!bare.includes("mailto:"), "no email link is drawn for a client with none");
  });

  test("addressLines leaves out each part a client does not have", () => {
    const none = {
      addressLine1: null,
      addressLine2: null,
      city: null,
      region: null,
      postalCode: null,
      country: null,
    };

    equal(addressLines(none), []);
    equal(addressLines({ ...none, city: "Portland" }), ["Portland"]);
    equal(addressLines({ ...none, region: "OR", postalCode: "97205" }), ["OR 97205"]);
    equal(addressLines({ ...none, city: "Portland", postalCode: "97205" }), ["Portland 97205"]);

    equal(addressLines({ ...none, addressLine1: "410 Alder St", city: "Portland", region: "OR", country: "US" }), [
      "410 Alder St",
      "Portland, OR",
      "US",
    ]);

    equal(cityAndRegion(none), "");
    equal(cityAndRegion({ ...none, city: "Portland", region: "OR" }), "Portland, OR");
    equal(cityAndRegion({ ...none, region: "OR" }), "OR");
  });

  test("money, rates and terms are written as an invoice writes them", () => {
    equal(formatMoney(125000), "$1,250.00");
    equal(formatMoney(-5), "-$0.05");
    equal(formatMoney(125000, "EUR"), "€1,250.00");
    equal(formatRate(15000), "$150.00/hr");
    equal(termsLabel(30), "Net 30");
    equal(termsLabel(0), "Due on receipt");
    equal(clientsQuery(ClientFilter.Archived), "?status=archived");
  });

  test("a rate of 0 is not shown, and a lead or a prospect shows only terms a person changed", () => {
    const lead = saveClient({ name: "Larch Lead Works", lifecycle: ClientLifecycle.Lead });
    const prospect = saveClient({ name: "Larch Prospect Works", lifecycle: ClientLifecycle.Prospect, paymentTermsDays: 45 });
    const customer = saveClient({ name: "Larch Customer Works", defaultRateCents: 15000 });
    const former = saveClient({ name: "Larch Former Works", lifecycle: ClientLifecycle.Former });

    equal(shownRate(lead), "");
    equal(shownTerms(lead), "");
    equal(shownTerms(prospect), "Net 45");
    equal(shownRate(customer), "$150.00/hr");
    equal(shownTerms(customer), "Net 30");
    equal(shownTerms(former), "Net 30");
  });

  test("amountsOf and totalAmounts read a list of amounts", () => {
    const amounts: ClientAmounts[] = [
      { clientId: "a", owedCents: 100, unbilledCents: 5 },
      { clientId: "b", owedCents: 250, unbilledCents: 10 },
    ];

    equal(amountsOf(amounts, "b"), { clientId: "b", owedCents: 250, unbilledCents: 10 });
    equal(amountsOf(amounts, "c"), { clientId: "c", owedCents: 0, unbilledCents: 0 });
    equal(findAmounts(amounts, "b"), { clientId: "b", owedCents: 250, unbilledCents: 10 });
    equal(findAmounts(amounts, "c"), null);
    equal(findAmounts([], "a"), null);
    equal(totalAmounts(amounts), { clientId: "", owedCents: 350, unbilledCents: 15 });
    equal(totalAmounts([]), { clientId: "", owedCents: 0, unbilledCents: 0 });
  });

  test("withContact puts a saved contact in the list and keeps one primary", () => {
    const ana = contact("1", "Ana Ruiz", true);
    const ben = contact("2", "Ben Okafor", false);
    const cy = contact("3", "Cy Tran", false);

    equal(sortContacts([cy, ben, ana]).map((each) => each.name), ["Ana Ruiz", "Ben Okafor", "Cy Tran"]);

    const added = withContact([ana, ben], cy);

    equal(added.map((each) => `${each.name} ${each.isPrimary}`), [
      "Ana Ruiz true",
      "Ben Okafor false",
      "Cy Tran false",
    ]);

    const promoted = withContact([ana, ben, cy], { ...cy, isPrimary: true });

    equal(promoted.map((each) => `${each.name} ${each.isPrimary}`), [
      "Cy Tran true",
      "Ana Ruiz false",
      "Ben Okafor false",
    ]);

    equal(ana.isPrimary, true, "the list given is not changed");
  });

  test("the client form turns what a person typed into what saveClient takes", () => {
    configure({}, { authorize: () => true });

    const blank = blankClientForm();

    equal(blank.terms, "30");
    equal(toNewClient({ ...blank, name: "Aspen Dental", rate: "$1,250.5", terms: " 45 " }).defaultRateCents, 125050);
    equal(toNewClient({ ...blank, rate: "150", terms: "45" }).paymentTermsDays, 45);
    equal(toNewClient({ ...blank, rate: "", terms: "soon" }).defaultRateCents, -1);
    equal(toNewClient({ ...blank, rate: "", terms: "soon" }).paymentTermsDays, -1);
    equal(toNewClient(blank).id, undefined);

    const studio = northwind();
    const form = clientFormOf(studio);

    equal(form.rate, "150.00");
    equal(form.terms, "15");
    equal(form.open, false);
    equal(saveClient(toNewClient({ ...form, city: "Salem" })), { ...studio, city: "Salem" });

    const err = throws(() => saveClient(toNewClient({ ...form, rate: "a lot", terms: "" })));

    equal(Object.keys((err as ValidationError).errors ?? {}).sort(), ["defaultRateCents", "paymentTermsDays"]);
  });

  test("the contact form turns what a person typed into what saveContact takes", () => {
    configure({}, { authorize: () => true });

    const studio = northwind();
    const blank = blankContactForm();
    const ana = saveContact(toNewContact({ ...blank, name: "Ana Ruiz", isPrimary: true }, studio.id));

    equal(ana.clientId, studio.id);
    equal(ana.isPrimary, true);
    equal(ana.title, null);

    const form = contactFormOf(ana);

    equal(form.id, ana.id);
    equal(form.title, "");
    equal(saveContact(toNewContact({ ...form, title: "Owner" }, studio.id)).title, "Owner");
  });
});
