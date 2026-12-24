import { NotFoundError, Request, Response, test, assert, equal, throws } from "@elements/app";
import { configure } from "./test-user";
import { COMPANY_WORDS, ClientFilter, ClientLifecycle, OWNER_ME, clientsQuery, contactsQuery } from "./models";
import clientLoad, { ClientLinks } from "./pages/client";
import { Client } from "./pages/client/template";
import clientsLoad, { ClientsLinks, parseFilter } from "./pages/clients";
import { Clients } from "./pages/clients/template";
import contactLoad, { ContactLinks } from "./pages/contact";
import { Contact } from "./pages/contact/template";
import contactsLoad, { CONTACTS_PAGE_SIZE, ContactsLinks } from "./pages/contacts";
import { Contacts } from "./pages/contacts/template";
import importLoad, { ImportLinks } from "./pages/import";
import { Import } from "./pages/import/template";
import { archiveClient, saveClient, saveContact } from "./services";

/* The client names and user ids in this file are in no other test file:
   see the note at the top of schema.test.ts. */
const ADA = "88888888-8888-4888-8888-888888888888";

const BEN = "99999999-9999-4999-8999-999999999999";

const NO_ID = "00000000-0000-4000-8000-000000000000";

const RESPONSE = {} as unknown as Response;

const CRM = { words: COMPANY_WORDS, billing: false };

function request(params: Record<string, string>, query: Record<string, string> = {}): Request {
  return { params, query } as unknown as Request;
}

/* The links an app's pages pass, with addresses no package code writes. */
const CLIENTS_LINKS: ClientsLinks = {
  client: (id) => `/x-company/${id}/view`,
  import: "/x-import-file",
};

const CLIENT_LINKS: ClientLinks = {
  clients: "/x-company-list",
  contact: (id) => `/x-person/${id}/view`,
};

const CONTACTS_LINKS: ContactsLinks = {
  contact: (id) => `/x-person/${id}/view`,
  client: (id) => `/x-company/${id}/view`,
  import: "/x-import-file",
};

const CONTACT_LINKS: ContactLinks = {
  contacts: "/x-person-list",
  client: (id) => `/x-company/${id}/view`,
  contact: (id) => `/x-person/${id}/view`,
};

const IMPORT_LINKS: ImportLinks = {
  clients: "/x-company-list",
  contacts: "/x-person-list",
};

/* Rendered HTML without the comments that mark where a value was written. */
function joined(page: string): string {
  return page.replace(/<!--\[-->|<!--\]-->/g, "");
}

/* The words a person reads or hears in rendered HTML: its text, and the
   values of the attributes that are read out or shown. */
function written(page: string): string {
  const attributes = [...page.matchAll(/\b(?:aria-label|placeholder|title|alt)=(['"])(.*?)\1/g)].map((match) => match[2]);

  return `${page.replace(/<[^>]*>/g, " ")} ${attributes.join(" ")}`;
}

/* Every href in rendered HTML, in the order written. */
function hrefs(page: string): string[] {
  return [...page.matchAll(/href=['"]([^'"]*)['"]/g)].map((match) => match[1]);
}

function allow(): void {
  configure({}, {
    authorize: () => true,
    users: () => [
      { id: ADA, name: "Ada Whitlock" },
      { id: BEN, name: "Ben Okafor" },
    ],
    currentUserId: () => ADA,
  });
}

/* Two companies with three people, and an archived one with one. */
function ground() {
  const harbor = saveClient({ name: "Words Harbor Co", lifecycle: ClientLifecycle.Lead, ownerUserId: ADA, city: "Salem" });
  const mill = saveClient({ name: "Words Mill Co", ownerUserId: BEN, note: "Renews in January." });
  const gone = archiveClient(saveClient({ name: "Words Gone Co" }).id);
  const ana = saveContact({ clientId: harbor.id, name: "Ana Words", title: "Buyer", email: "ana@words.example", isPrimary: true });
  const cy = saveContact({ clientId: harbor.id, name: "Cy Words", phone: "(503) 555-0101" });
  const dee = saveContact({ clientId: mill.id, name: "Dee Words" });

  saveContact({ clientId: gone.id, name: "Eli Words" });

  return { harbor, mill, gone, ana, cy, dee };
}

test("words", () => {
  test("the pages use the words of a service business unless an app's page passes others", () => {
    allow();

    const made = ground();
    const clients = joined(new Clients({ links: CLIENTS_LINKS, data: clientsLoad(request({}), RESPONSE) }).toHtml());

    assert(clients.includes(">Clients</h1>"), "the heading");
    assert(clients.includes("Add client"), "the button");
    assert(clients.includes("Search clients"), "the search");
    assert(clients.includes("2 active clients"), "the count");
    assert(clients.includes("Terms"), "a service business has payment terms");
    assert(!clients.includes("Primary contact"), "and no primary contact column");

    const data = clientsLoad(request({}), RESPONSE, CRM);
    const companies = joined(new Clients({ links: CLIENTS_LINKS, data }).toHtml());

    equal(data.title, "Companies");
    equal(data.billing, false);
    equal(data.canReadAmounts, false, "no billing means no rates and no amounts");
    assert(companies.includes(">Companies</h1>"), "the heading");
    assert(companies.includes("Add company"), "the button");
    assert(companies.includes("Search companies"), "the search");
    assert(companies.includes("2 active companies"), "the count");
    assert(companies.includes("Primary person"), "the primary contact column");
    assert(companies.includes("Ana Words"), "the primary contact's name");
    assert(!companies.includes("Terms") && !companies.includes("Hourly rate"), "no terms and no rate");
    equal(written(companies).match(/\b\w*(client|contact)\w*\b/gi) ?? [], [], "no word of the other vocabulary is left");

    const one = clientLoad(request({ id: made.harbor.id }), RESPONSE, CRM);
    const company = joined(new Client({ links: CLIENT_LINKS, data: one }).toHtml());

    assert(company.includes("Add person"), "a person is added");
    assert(company.includes(">People<"), "the people of the company");
    assert(!company.includes("Hourly rate") && !company.includes("Payment terms"), "no rate and no terms");

    equal(contactsLoad(request({}), RESPONSE, CRM).title, "People");
    equal(contactsLoad(request({}), RESPONSE).title, "Contacts");
    equal(importLoad(request({}), RESPONSE, CRM).words, COMPANY_WORDS);
  });

  test("the clients page filters by lifecycle and by owner, and keeps both in its links", () => {
    allow();
    ground();

    equal(parseFilter("lead"), ClientFilter.Lead);
    equal(parseFilter("partner"), ClientFilter.Active);

    const leads = clientsLoad(request({}, { status: "lead", owner: OWNER_ME }), RESPONSE, CRM);

    equal(leads.filter, ClientFilter.Lead);
    equal(leads.owner, OWNER_ME);
    equal(leads.clients.map((client) => client.name), ["Words Harbor Co"]);
    equal(leads.hasOwners, true);
    equal(leads.hasMine, true);

    equal(clientsLoad(request({}, { owner: BEN }), RESPONSE).clients.map((client) => client.name), ["Words Mill Co"]);
    equal(clientsLoad(request({}, { owner: NO_ID }), RESPONSE).owner, "", "an owner the app does not list is no filter");
    equal(clientsQuery(ClientFilter.Lead, "harbor", 2, OWNER_ME), "?status=lead&q=harbor&owner=me&page=2");
    equal(contactsQuery("", 1, ""), "?");
    equal(contactsQuery("ana", 3, BEN), `?q=ana&owner=${BEN}&page=3`);

    const page = joined(new Clients({ links: CLIENTS_LINKS, data: leads }).toHtml());

    assert(page.includes("1 lead"), "the count names the lifecycle");
    assert(page.includes("Ada Whitlock"), "the owner's name is shown");
    assert(page.includes(">Mine<"), "the owner filter offers the current user");

    configure({}, { authorize: () => true });

    const plain = clientsLoad(request({}, { owner: OWNER_ME }), RESPONSE);

    equal(plain.hasOwners, false);
    equal(plain.owner, "", "with no users hook there is no owner filter");
    assert(!new Clients({ links: CLIENTS_LINKS, data: plain }).toHtml().includes("Owner"), "and no owner column");
  });

  test("the contacts page lists one page of people, and every link is from links or is a query", () => {
    allow();

    const made = ground();
    const data = contactsLoad(request({}, { q: "words" }), RESPONSE, CRM);

    equal(data.contacts.map((contact) => contact.name), ["Ana Words", "Cy Words", "Dee Words"]);
    equal(data.total, 3);
    equal(data.pageSize, CONTACTS_PAGE_SIZE);
    equal(contactsLoad(request({}, { q: "words", page: "9" }), RESPONSE).page, 1, "a page past the last is the last");
    equal(contactsLoad(request({}, { owner: OWNER_ME }), RESPONSE).contacts.map((contact) => contact.name), ["Ana Words", "Cy Words"]);

    const page = joined(new Contacts({ links: CONTACTS_LINKS, data }).toHtml());

    assert(page.includes(">People</h1>"), "the heading");
    assert(page.includes("3 people"), "the count");
    assert(page.includes("Words Harbor Co"), "a person's company");
    assert(page.includes("Buyer") && page.includes("(503) 555-0101"), "the title and the phone");
    assert(page.includes("Ben Okafor"), "the owner of the person's company");

    equal(hrefs(page), [
      "/x-import-file",
      `/x-person/${made.ana.id}/view`,
      `/x-company/${made.harbor.id}/view`,
      "mailto:ana@words.example",
      `/x-person/${made.cy.id}/view`,
      `/x-company/${made.harbor.id}/view`,
      `/x-person/${made.dee.id}/view`,
      `/x-company/${made.mill.id}/view`,
    ]);

    const none = new Contacts({ links: { ...CONTACTS_LINKS, import: null }, data }).toHtml();

    assert(!hrefs(none).includes("/x-import-file"), "with no import link there is no Import button");
  });

  test("the contact page shows one person, the client and the other people there, with links from links", () => {
    allow();

    const made = ground();
    const data = contactLoad(request({ id: made.ana.id }), RESPONSE, CRM);

    equal(data.title, "Ana Words");
    equal(data.client.id, made.harbor.id);
    equal(data.client.defaultRateCents, 0);
    equal(data.others.map((contact) => contact.name), ["Cy Words"]);

    const page = joined(new Contact({ links: CONTACT_LINKS, data }).toHtml());

    assert(page.includes(">Ana Words</h1>"), "the heading");
    assert(page.includes("Buyer at Words Harbor Co"), "who the person is");
    assert(page.includes("Others at Words Harbor Co"), "the other people");
    assert(page.includes("Ada Whitlock"), "the owner of the company");
    assert(page.includes("Lead"), "the status of the company");

    equal(hrefs(page), [
      "/x-person-list",
      `/x-company/${made.harbor.id}/view`,
      "mailto:ana@words.example",
      `/x-person/${made.cy.id}/view`,
    ]);

    assert(throws(() => contactLoad(request({ id: NO_ID }), RESPONSE)) instanceof NotFoundError, "no contact has the id");
    assert(throws(() => contactLoad(request({ id: "ana" }), RESPONSE)) instanceof NotFoundError, "an id is a uuid");
  });

  test("the client page links a contact to links.contact, shows the note and takes content in its named slots", () => {
    allow();

    const made = ground();
    const page = new Client({ links: CLIENT_LINKS, data: clientLoad(request({ id: made.mill.id }), RESPONSE, CRM) }).toHtml();

    assert(page.includes("Renews in January."), "the note is shown");
    assert(page.includes("work-clients-client-region"), "the page has the regions an app fills");

    equal(hrefs(page), ["/x-company-list", `/x-person/${made.dee.id}/view`]);

    const unlinked = new Client({
      links: { clients: "/x-company-list", contact: null },
      data: clientLoad(request({ id: made.mill.id }), RESPONSE, CRM),
    }).toHtml();

    equal(hrefs(unlinked), ["/x-company-list"], "with no contact link a contact's name is text");
  });

  test("the import page links back to the list and to nothing else", () => {
    allow();

    const data = importLoad(request({}), RESPONSE, CRM);
    const page = joined(new Import({ links: IMPORT_LINKS, data }).toHtml());

    equal(data.title, "Import");
    assert(page.includes("Add companies and people from a CSV file."), "the page says what it does in the app's words");
    assert(page.includes("up to 2 MB"), "and the largest file it takes");
    equal(hrefs(page), ["/x-company-list"]);
  });
});
