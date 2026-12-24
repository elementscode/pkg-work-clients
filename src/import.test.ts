import { File, ForbiddenError, ValidationError, test, assert, equal, throws, db } from "@elements/app";
import { configure } from "./test-user";
import { exportClients, exportContacts } from "./export";
import { importFile, matchFields, parseCsv, previewImport } from "./import";
import {
  Client,
  ClientLifecycle,
  IMPORT_MAX_BYTES,
  ImportField,
  ImportProblemReason,
  ImportRequest,
  importProblemText,
  WorkClientsAction,
  CLIENT_WORDS,
  COMPANY_WORDS,
} from "./models";
import { listClients, listContacts, listContactsPage, saveClient, saveContact } from "./services";

/* The client names and emails in this file are in no other test file: see
   the note at the top of schema.test.ts. */
const BY_HEADINGS: ImportRequest = { fields: null, lifecycle: ClientLifecycle.Customer };

function allow(onSaved?: (client: Client) => unknown): void {
  configure({}, { authorize: () => true, onSaved });
}

/* A text as the file a browser sends. */
function csv(text: string, name: string = "list.csv"): File {
  const data = new TextEncoder().encode(text);

  return new File({ name, size: data.length, contentType: "text/csv", data, lastModified: new Date(0) });
}

/* What the two tables hold of this file's rows, counted. */
function stored(): { clients: number; contacts: number } {
  return db.query<{ clients: number; contacts: number }>`
    select
      (select count(*)::int from workClients.clients where name like 'Import %') as clients,
      (
        select count(*)::int
        from workClients.contacts p
        join workClients.clients c on c.id = p.clientId
        where c.name like 'Import %'
      ) as contacts
  `.firstOrThrow();
}

function messageOf(call: () => unknown): string {
  const err = throws(call);

  assert(err instanceof ValidationError, `threw ${err}`);

  return (err as Error).message;
}

const LIST = [
  "Company,First name,Last name,Job title,Email,Phone,City,State,Status,Notes",
  'Import Alder Co,Ana,Ruiz,Owner,ana@import-alder.example,(503) 555-0101,Portland,OR,Lead,"Asked for a quote, twice"',
  "Import Alder Co,Ben,Okafor,,ben@import-alder.example,,Portland,OR,Lead,",
  "import alder co,Ana,Ruiz,Owner,ANA@import-alder.example,,,,,",
  "Import Birch Co,,,,,,Salem,OR,,",
  "Import Cedar Co,Cy,Novak,,not-an-email,,,,,",
  ",Dee,Ortega,,dee@import-none.example,,,,,",
  "Import Elm Co,,,Buyer,,,,,,",
  "Import Fir Co,Flo,Quimby,,,,,,partner,",
  "Import Gum Co,Gus,Farrow,,,,,,customers,",
  "Import Gum Co,Gus,Farrow,,,,,,,",
  "",
].join("\r\n");

test("import", () => {
  test("parseCsv reads quoted fields, doubled quotes, line ends inside quotes and either line ending", () => {
    equal(parseCsv('a,b\r\n1,"x, y"\n"he said ""hi""","two\nlines"\r\n'), [
      ["a", "b"],
      ["1", "x, y"],
      ['he said "hi"', "two\nlines"],
    ]);

    equal(parseCsv("\ufeffName;City\n North Mill ; Salem \n;\n"), [
      ["Name", "City"],
      ["North Mill", "Salem"],
    ]);

    equal(parseCsv("Name\tCity\nNorth Mill\tSalem"), [
      ["Name", "City"],
      ["North Mill", "Salem"],
    ]);

    equal(parseCsv(""), []);
  });

  test("matchFields matches headings whatever their capitals and spacing, each field once", () => {
    equal(matchFields(["Company Name", "E-mail", "first_name", "LAST NAME", "Zip", "Shoe size", "Email"]), [
      ImportField.ClientName,
      ImportField.ContactEmail,
      ImportField.ContactFirstName,
      ImportField.ContactLastName,
      ImportField.PostalCode,
      null,
      null,
    ]);

    equal(matchFields(["Name", "City"]), [ImportField.ClientName, ImportField.City]);
    equal(matchFields(["Name", "Company"]), [ImportField.ContactName, ImportField.ClientName]);
  });

  test("a preview counts what an import adds, finds and leaves out, and writes nothing", () => {
    allow();

    const gum = saveClient({ name: "Import Gum Co" });

    saveContact({ clientId: gum.id, name: "Gus Farrow" });

    const before = stored();
    const preview = previewImport(csv(LIST), BY_HEADINGS);

    equal(preview.ready, true);
    equal(preview.columns.map((column) => column.field), [
      ImportField.ClientName,
      ImportField.ContactFirstName,
      ImportField.ContactLastName,
      ImportField.ContactTitle,
      ImportField.ContactEmail,
      ImportField.ContactPhone,
      ImportField.City,
      ImportField.Region,
      ImportField.Lifecycle,
      ImportField.Note,
    ]);

    equal(preview.rows.length, 5);
    equal(preview.rows[0].cells[9], "Asked for a quote, twice");

    equal(preview.counts, {
      rows: 10,
      clientsAdded: 2,
      clientsFound: 1,
      contactsAdded: 2,
      contactsFound: 3,
      problems: 4,
    });

    equal(preview.problems, [
      { row: 6, reason: ImportProblemReason.BadEmail, value: "not-an-email" },
      { row: 7, reason: ImportProblemReason.NoClientName, value: "" },
      { row: 8, reason: ImportProblemReason.NoContactName, value: "" },
      { row: 9, reason: ImportProblemReason.BadLifecycle, value: "partner" },
    ]);

    equal(importProblemText(preview.problems[1], COMPANY_WORDS), "Row 7 has no company name.");
    equal(importProblemText(preview.problems[1], CLIENT_WORDS), "Row 7 has no client name.");
    equal(stored(), before);
  });

  test("an import adds the new clients and people in one transaction and reports each client added", () => {
    const saved: string[] = [];

    allow((client) => {
      saved.push(`${client.name} ${client.lifecycle}`);
    });

    const result = importFile(csv(LIST), BY_HEADINGS);

    equal(result.counts, {
      rows: 10,
      clientsAdded: 3,
      clientsFound: 0,
      contactsAdded: 3,
      contactsFound: 2,
      problems: 4,
    });

    equal(saved.sort(), ["Import Alder Co lead", "Import Birch Co customer", "Import Gum Co customer"]);

    const clients = listClients().filter((client) => client.name.startsWith("Import "));
    const alder = clients[0];

    equal(alder.city, "Portland");
    equal(alder.note, "Asked for a quote, twice");
    equal(alder.defaultRateCents, 0);

    equal(
      listContacts(alder.id).map((contact) => `${contact.name} ${contact.email} ${contact.isPrimary}`),
      ["Ana Ruiz ana@import-alder.example true", "Ben Okafor ben@import-alder.example false"],
    );

    equal(listContacts(alder.id)[0].title, "Owner");
    equal(listContacts(alder.id)[0].phone, "(503) 555-0101");

    const again = importFile(csv(LIST), BY_HEADINGS);

    equal(again.counts.clientsAdded, 0, "a second import of the file adds no client");
    equal(again.counts.contactsAdded, 0, "and no person");
    equal(again.counts.clientsFound, 3);
    equal(again.counts.contactsFound, 5);
    equal(stored(), { clients: 3, contacts: 3 });
  });

  test("a request names the field of each column and the lifecycle of a row that names none", () => {
    allow();

    const file = csv("A,B,C\nImport Hazel Co,Hal Prescott,hal@import-hazel.example\n");
    const unmatched = previewImport(file, BY_HEADINGS);

    equal(unmatched.ready, false);
    equal(unmatched.counts.clientsAdded, 0);
    assert(messageOf(() => importFile(file, BY_HEADINGS)).includes("Match one column"), "nothing is imported");

    const request: ImportRequest = {
      fields: [ImportField.ClientName, ImportField.ContactName, ImportField.ContactEmail],
      lifecycle: ClientLifecycle.Prospect,
    };

    equal(previewImport(file, request).counts.clientsAdded, 1);
    importFile(file, request);

    const hazel = listClients().find((client) => client.name === "Import Hazel Co");

    equal(hazel?.lifecycle, ClientLifecycle.Prospect);
    equal(listContacts(hazel?.id ?? "").map((contact) => contact.name), ["Hal Prescott"]);

    // A field given to two columns is kept for the first.
    const twice = previewImport(file, { ...request, fields: [ImportField.ClientName, ImportField.ClientName, null] });

    equal(twice.columns.map((column) => column.field), [ImportField.ClientName, null, null]);
  });

  test("a hook that throws for one client leaves nothing of the import", () => {
    allow((client) => {
      if (client.name === "Import Gum Co") {
        throw new Error("the hook failed");
      }
    });

    throws(() => importFile(csv(LIST), BY_HEADINGS));
    equal(stored(), { clients: 0, contacts: 0 });
  });

  test("an import that adds a person to a client the person importing may not manage is refused and writes nothing", () => {
    allow();

    const theirs = saveClient({ name: "Import Theirs Co", ownerUserId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" });
    const before = stored();
    const asked: (string | null)[] = [];

    // A person who may import, and may manage only a client with no owner.
    configure({}, {
      authorize: (action, about) => {
        if (action !== WorkClientsAction.Manage) {
          return true;
        }

        asked.push(about.client?.name ?? null);

        return about.client !== null && about.client.ownerUserId === null;
      },
    });

    const file = [
      "Company,Name,Email",
      "Import Fresh Co,Ana Ruiz,ana@import-fresh.example",
      "Import Theirs Co,Mal Intent,mal@import-theirs.example",
      "import theirs co,Mel Intent,mel@import-theirs.example",
    ].join("\n");

    assert(throws(() => importFile(csv(file), BY_HEADINGS)) instanceof ForbiddenError, "the import is refused");
    equal(asked, ["Import Theirs Co"], "the hook is asked once about the stored client");
    equal(stored(), before);
    equal(listContacts(theirs.id), []);

    // A file that only names the client, and adds nobody to it, is imported.
    asked.length = 0;

    const fine = importFile(csv("Company,Name,Email\nImport Theirs Co,,\nImport Fresh Co,Ana Ruiz,ana@import-fresh.example"), BY_HEADINGS);

    equal(asked, []);
    equal(fine.counts.clientsAdded, 1);
    equal(fine.counts.clientsFound, 1);
    equal(listContacts(theirs.id), []);
  });

  test("a heading and a cell named __proto__ or constructor are text like any other", () => {
    allow();

    const file = [
      "Company,__proto__,constructor,Name,Email",
      "Import __proto__,polluted,toString,constructor,proto@import-proto.example",
      "constructor,x,y,__proto__,ctor@import-proto.example",
    ].join("\n");

    const preview = previewImport(csv(file), BY_HEADINGS);

    equal(preview.columns.map((column) => column.field), [
      ImportField.ClientName,
      null,
      null,
      ImportField.ContactName,
      ImportField.ContactEmail,
    ]);

    equal(preview.counts.clientsAdded, 2);
    equal(preview.counts.contactsAdded, 2);
    equal(importFile(csv(file), BY_HEADINGS).counts.clientsAdded, 2);
    equal(({} as Record<string, unknown>).polluted, undefined);

    db.query`
      delete from workClients.clients
      where name = 'constructor'
    `;
  });

  test("a file's name is never a path: a name with ../ and an absolute name import the same rows", () => {
    allow();

    const text = "Company\nImport Named Co\n";

    equal(previewImport(csv(text, "../../x"), BY_HEADINGS).counts.clientsAdded, 1);
    equal(previewImport(csv(text, "/etc/passwd"), BY_HEADINGS).counts.clientsAdded, 1);
    equal(importFile(csv(text, "../../x"), BY_HEADINGS).counts.clientsAdded, 1);
    equal(stored().clients, 1);
  });

  test("a file of the largest size made of spaces and quotes is read in the time of any other file", () => {
    allow();

    const half = Math.floor((IMPORT_MAX_BYTES - 20) / 2);
    const hostile = `Company\n${" ".repeat(half)}a${'"'.repeat(half)}\n`;
    const started = Date.now();
    const preview = previewImport(csv(hostile), BY_HEADINGS);

    equal(preview.counts.rows, 1);
    assert(Date.now() - started < 3000, `the file took ${Date.now() - started} ms`);
  });

  test("a file that is too large, is not text or has no rows is refused with a sentence", () => {
    allow();

    const large = csv(`Company\n${"Import Large Co\n".repeat(IMPORT_MAX_BYTES / 10)}`);

    assert(large.data.length > IMPORT_MAX_BYTES, "the file is over the limit");
    assert(messageOf(() => previewImport(large, BY_HEADINGS)).includes("the largest file an import takes is 2 MB"));
    assert(messageOf(() => importFile(large, BY_HEADINGS)).includes("Split it into smaller files"));

    const binary = new File({
      name: "sheet.xlsx",
      size: 4,
      contentType: "application/octet-stream",
      data: new Uint8Array([80, 75, 0, 4]),
      lastModified: new Date(0),
    });

    assert(messageOf(() => previewImport(binary, BY_HEADINGS)).includes("not a CSV file"));
    assert(messageOf(() => previewImport(csv("Company\n"), BY_HEADINGS)).includes("no rows under its heading row"));
    equal(stored(), { clients: 0, contacts: 0 });
  });

  test("the two exports are read back by an import, which finds every row already there", () => {
    allow();
    importFile(csv(LIST), BY_HEADINGS);

    const clients = previewImport(csv(exportClients({ query: "Import " })), BY_HEADINGS);

    equal(clients.ready, true);
    equal(clients.counts.rows, 3);
    equal(clients.counts.clientsAdded, 0);
    equal(clients.counts.clientsFound, 3);
    equal(clients.counts.contactsAdded, 0);
    equal(clients.counts.problems, 0);

    const people = previewImport(csv(exportContacts({ query: "Import " })), BY_HEADINGS);

    equal(people.counts.rows, listContactsPage({ query: "Import " }, 50, 0).total);
    equal(people.counts.clientsAdded, 0);
    equal(people.counts.contactsAdded, 0);
    equal(people.counts.contactsFound, 3);
    equal(people.counts.problems, 0);
  });
});
