import { File, Request, Response, ValidationError, test, assert, equal, throws, db } from "@elements/app";
import { isEmailAddress } from "./address";
import { configure as configurePackage } from "./configure";
import { exportClients, exportContacts } from "./export";
import { importFile, previewImport } from "./import";
import * as workClients from "./index";
import { createLead } from "./leads";
import { ClientLifecycle, ImportProblemReason, WorkClientsAction, mailtoHref } from "./models";
import clientLoad from "./pages/client";
import { Client } from "./pages/client/template";
import contactLoad from "./pages/contact";
import { Contact } from "./pages/contact/template";
import contactsLoad from "./pages/contacts";
import { Contacts } from "./pages/contacts/template";
import { saveClient, saveContact, storeClient, storeContact } from "./services";
import { ClientFacts } from "./templates/client-facts";
import { configure } from "./test-user";

const RESPONSE = {} as unknown as Response;

/* The client names and emails in this file are in no other test file: see
   the note at the top of schema.test.ts. */

/* Text that is not one email address, each with the reason. */
const NOT_ONE_ADDRESS: Record<string, string> = {
  "two addresses with a comma": "a@address.test, b@evil.test",
  "two addresses with a comma and no space": "a@address.test,b@evil.test",
  "a new line and a Bcc header": "a@address.test\nBcc: x@evil.test",
  "a carriage return, a new line and a Bcc header": "a@address.test\r\nBcc: x@evil.test",
  "a semicolon": "a@address.test;b@evil.test",
  "a name and angle brackets": "Ada <a@address.test>",
  "a group": "team:a@address.test",
  "a comment": "a@address.test(b@evil.test)",
  "a quoted name": "\"a@evil.test\"@address.test",
  "a space inside": "a @address.test",
  "a null character": "a\u0000@address.test",
  "two at signs": "a@b@address.test",
  "no at sign": "a.address.test",
  "no dot after the at sign": "a@address",
  "255 characters": `${"a".repeat(242)}@address.test`,

  // Seven texts isEmailAddress of @elements/app answers true for.
  "the app's: a name": "Ada <a@x.test>",
  "the app's: two addresses with a space": "a@x.test b@evil.test",
  "the app's: a null character at the end": "a@x.test\u0000",
  "the app's: two at signs together": "a@@x.test",
  "the app's: nothing before the at sign": "@x.test",
  "the app's: nothing after the at sign": "a@",
  "the app's: a comment before the at sign": "a(b@evil.test)@x.test",
};

function stored(): number[] {
  const row = db.query<{ clients: number; contacts: number }>`
    select
      (select count(*)::int from workClients.clients where name like 'Address %') as clients,
      (
        select count(*)::int
        from workClients.contacts p
        join workClients.clients c on c.id = p.clientId
        where c.name like 'Address %'
      ) as contacts
  `.firstOrThrow();

  return [row.clients, row.contacts];
}

function fieldsOf(call: () => unknown): string[] {
  const err = throws(call);

  assert(err instanceof ValidationError, `threw ${err}`);

  return Object.keys((err as ValidationError).errors ?? {}).sort();
}

function csv(text: string): File {
  const data = new TextEncoder().encode(text);

  return new File({ name: "list.csv", size: data.length, contentType: "text/csv", data, lastModified: new Date(0) });
}

test("one address for each email", () => {
  test("the package's one check accepts one address of at most 254 characters and refuses every other text", () => {
    equal(isEmailAddress("ana@example.com"), true);
    equal(isEmailAddress("ana.ruiz+news@mail.example.co.uk"), true);
    equal(isEmailAddress(`${"a".repeat(241)}@address.test`), true);

    for (const [why, text] of Object.entries(NOT_ONE_ADDRESS)) {
      equal([why, isEmailAddress(text)], [why, false]);
    }

    equal(isEmailAddress(["a@address.test"]), false);
    equal("isEmailAddress" in workClients, false, "the check is the package's own and is not exported");
  });

  test("text of 200,000 characters is refused by its length", () => {
    const hostile = "a@" + ".".repeat(200000) + "@";
    const started = Date.now();

    configurePackage({}, { authorize: (action) => action === WorkClientsAction.CreateLead, currentUserId: () => null });

    equal(isEmailAddress(hostile), false);
    equal(fieldsOf(() => createLead({ name: "Address Hostile", email: hostile })), ["email"]);
    assert(Date.now() - started < 1000, `it took ${Date.now() - started} ms`);
  });

  test("the public lead form refuses text that is not one address, and adds nothing", () => {
    let told = 0;

    configurePackage({}, {
      authorize: (action) => action === WorkClientsAction.CreateLead,
      currentUserId: () => null,
      onLead: () => {
        told++;
      },
    });

    for (const [why, email] of Object.entries(NOT_ONE_ADDRESS)) {
      equal([why, fieldsOf(() => createLead({ company: "Address Lead Co", name: "Ana Ruiz", email }))], [why, ["email"]]);
    }

    equal(stored(), [0, 0]);
    equal(told, 0);
  });

  test("saveContact and saveClient refuse text that is not one address, and write nothing", () => {
    configure({}, { authorize: () => true });

    const client = saveClient({ name: "Address Held Co", billingEmail: "billing@address.test" });
    const contact = saveContact({ clientId: client.id, name: "Ana Ruiz", email: "ana@address.test" });

    for (const [why, email] of Object.entries(NOT_ONE_ADDRESS)) {
      equal([why, fieldsOf(() => saveContact({ clientId: client.id, name: "New Person", email }))], [why, ["email"]]);
      equal([why, fieldsOf(() => saveContact({ id: contact.id, clientId: client.id, name: "Ana Ruiz", email }))], [why, ["email"]]);
      equal([why, fieldsOf(() => saveClient({ name: "Address New Co", billingEmail: email }))], [why, ["billingEmail"]]);
      equal([why, fieldsOf(() => saveClient({ id: client.id, name: "Address Held Co", billingEmail: email }))], [why, ["billingEmail"]]);
    }

    equal(stored(), [1, 1]);

    const kept = db.query<{ billingEmail: string; email: string }>`
      select
        c.billingEmail,
        p.email
      from workClients.clients c
      join workClients.contacts p on p.clientId = c.id
      where c.id = ${client.id}
    `.firstOrThrow();

    equal(kept, { billingEmail: "billing@address.test", email: "ana@address.test" });
  });

  test("an import leaves out a row whose email is not one address, and stores no such email", () => {
    configure({}, { authorize: () => true });

    const file = [
      "Company,Name,Email,Billing email",
      'Address One Co,Ana Ruiz,"a@address.test, b@evil.test",',
      'Address Two Co,Ben Okafor,"a@address.test\nBcc: x@evil.test",',
      'Address Three Co,Cy Novak,cy@address.test,"billing@address.test;x@evil.test"',
      "Address Four Co,Di Okoro,di@address.test,billing@address.test",
    ].join("\n");

    const preview = previewImport(csv(file), { fields: null, lifecycle: ClientLifecycle.Customer });

    equal(preview.counts.problems, 3);
    equal(preview.problems.map((problem) => problem.reason), [
      ImportProblemReason.BadEmail,
      ImportProblemReason.BadEmail,
      ImportProblemReason.BadEmail,
    ]);

    const result = importFile(csv(file), { fields: null, lifecycle: ClientLifecycle.Customer });

    equal(result.counts.clientsAdded, 1);
    equal(result.counts.contactsAdded, 1);
    equal(stored(), [1, 1]);

    const emails = db.query<{ email: string }>`
      select coalesce(p.email, '') || ' ' || coalesce(c.billingEmail, '') as email
      from workClients.contacts p
      join workClients.clients c on c.id = p.clientId
      where c.name like 'Address %'
    `.all();

    equal(emails.map((row) => row.email), ["di@address.test billing@address.test"]);
  });

  test("the link of a stored address names that one address, with no recipient, subject or body from its text", () => {
    configure({}, { authorize: () => true });

    // One address by the check: the text before the last "@" is its name.
    const email = "x?cc=boss%40corp.test&subject=Invoice@evil.test";
    const href = "mailto:x%3Fcc%3Dboss%2540corp.test%26subject%3DInvoice@evil.test";

    equal(isEmailAddress(email), true);
    equal(mailtoHref(email), href);
    equal(mailtoHref("ana.ruiz@mail.example.co.uk"), "mailto:ana.ruiz@mail.example.co.uk");

    const client = saveClient({ name: "Address Link Co", billingEmail: email });
    const contact = saveContact({ clientId: client.id, name: "Address Link Person", email, isPrimary: true });
    const about = (id: string, query: Record<string, string> = {}) => ({ params: { id }, query }) as unknown as Request;

    const pages: Record<string, string> = {
      "the client page": new Client({
        links: { clients: "/x-clients", contact: null },
        data: clientLoad(about(client.id), RESPONSE),
      }).toHtml(),
      "the contact page": new Contact({
        links: { contacts: "/x-contacts", client: (id) => `/x-client/${id}`, contact: (id) => `/x-contact/${id}` },
        data: contactLoad(about(contact.id), RESPONSE),
      }).toHtml(),
      "the contacts page": new Contacts({
        links: { contact: (id) => `/x-contact/${id}`, client: (id) => `/x-client/${id}`, import: null },
        data: contactsLoad(about("", { q: "Address Link Person" }), RESPONSE),
      }).toHtml(),
      "the client facts": new ClientFacts({ client }).toHtml(),
    };

    const links: Record<string, number> = {};

    for (const [name, page] of Object.entries(pages)) {
      const mailtos = [...page.matchAll(/href=['"](mailto:[^'"]*)['"]/g)].map((match) => match[1]);

      links[name] = mailtos.length;

      for (const mailto of mailtos) {
        equal([name, mailto], [name, href]);
      }
    }

    // The client page links the billing email and the contact's email.
    equal(links, { "the client page": 2, "the contact page": 1, "the contacts page": 1, "the client facts": 1 });
  });

  test("an exported cell that starts with a formula character after spaces, a tab or a carriage return gets a ' in front", () => {
    configure({}, { authorize: () => true });

    const cells = ["=1+1", "+1", "-1", "@SUM(A1)", "  =1+1", "\t=1+1", "\r=1+1", " \t=1", "plain", "a=b"];

    cells.forEach((cell, at) => {
      const client = storeClient({ name: `Address Export ${at}`, city: cell, note: cell });

      // A name is stored trimmed, so the title holds the cell as it is.
      storeContact({ clientId: client.id, name: `Address Person ${at}`, isPrimary: true });

      db.query`
        update workClients.contacts
        set title = ${cell}
        where clientId = ${client.id}
      `;

      db.query`
        update workClients.clients
        set
          city = ${cell},
          note = ${cell}
        where id = ${client.id}
      `;
    });

    const guarded = (cell: string): string => `"'${cell}"`;
    const clients = exportClients({ query: "Address Export" });
    const contacts = exportContacts({ query: "Address Person" });

    for (const cell of cells.slice(0, 8)) {
      assert(clients.includes(`,${guarded(cell)},`), `the clients file guards ${JSON.stringify(cell)}`);
      assert(contacts.includes(`,${guarded(cell)},`), `the contacts file guards ${JSON.stringify(cell)}`);
      assert(!clients.includes(`,"${cell}",`), `the clients file has no bare ${JSON.stringify(cell)}`);
    }

    assert(clients.includes(',"plain",') && clients.includes(',"a=b",'), "other cells are as they are");
  });
});
