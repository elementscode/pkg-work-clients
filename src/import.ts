import { File, ValidationError, db } from "@elements/app";
import { authorize } from "./configure";
import {
  CLIENT_LIFECYCLES,
  ClientLifecycle,
  IMPORT_FIELDS,
  IMPORT_MAX_BYTES,
  ImportColumn,
  ImportCounts,
  ImportField,
  ImportPreview,
  ImportProblem,
  ImportProblemReason,
  ImportRequest,
  ImportResult,
  WorkClientsAction,
} from "./models";
import { isEmailAddress } from "./address";
import { reportAdded, storedClient } from "./services";

/* How many rows of the file a preview holds, and how many problems. */
const PREVIEW_ROWS = 5;

const PREVIEW_PROBLEMS = 20;

/* The characters a file's fields can be separated by. */
const DELIMITERS = [",", ";", "\t"];

/* What importing refuses a file with: a ValidationError whose message is a
   sentence the import page shows. */
function refusal(message: string): ValidationError {
  return new ValidationError(message);
}

/* How often a character is in the first line of a text, outside quotes. */
function countOutsideQuotes(text: string, character: string): number {
  let count = 0;
  let quoted = false;

  for (const each of text) {
    if (each === '"') {
      quoted = !quoted;
    } else if (!quoted && (each === "\n" || each === "\r")) {
      break;
    } else if (!quoted && each === character) {
      count++;
    }
  }

  return count;
}

/* The character that separates the fields of a file: the one of comma,
   semicolon and tab its first line has most of. */
function delimiterOf(text: string): string {
  let best = DELIMITERS[0];
  let most = 0;

  for (const delimiter of DELIMITERS) {
    const count = countOutsideQuotes(text, delimiter);

    if (count > most) {
      best = delimiter;
      most = count;
    }
  }

  return best;
}

/**
 * The records of the text of a CSV file, each a list of its fields, trimmed.
 * A field in quotes can hold the separator, a line end, and a quote written
 * twice. Lines end with a line feed, a carriage return or both. A record
 * whose every field is empty is left out. The separator is a comma, a
 * semicolon or a tab, found from the first line.
 */
export function parseCsv(given: string): string[][] {
  const text = given.charCodeAt(0) === 0xfeff ? given.slice(1) : given;
  const delimiter = delimiterOf(text);
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let quoted = false;

  // Whether the field so far is only spaces. It is kept as the field grows,
  // so a quote is decided on without reading the field again.
  let blank = true;

  const endField = (): void => {
    record.push(field.trim());
    field = "";
    blank = true;
  };

  const endRecord = (): void => {
    endField();

    if (record.some((each) => each !== "")) {
      records.push(record);
    }

    record = [];
  };

  for (let at = 0; at < text.length; at++) {
    const character = text[at];

    if (quoted) {
      if (character === '"' && text[at + 1] === '"') {
        field += '"';
        at++;
      } else if (character === '"') {
        quoted = false;

        // The field is what the quotes held, read once here.
        blank = field.trim() === "";
      } else {
        field += character;
      }
    } else if (character === '"' && blank) {
      field = "";
      quoted = true;
      blank = false;
    } else if (character === delimiter) {
      endField();
    } else if (character === "\r" || character === "\n") {
      if (character === "\r" && text[at + 1] === "\n") {
        at++;
      }

      endRecord();
    } else {
      field += character;
      blank = blank && character.trim() === "";
    }
  }

  endRecord();

  return records;
}

/* The headings each field is matched by, in lower case with only letters
   and digits. "name" is matched apart: see matchFields. */
const HEADINGS: Record<ImportField, string[]> = {
  [ImportField.ClientName]: [
    "company",
    "companyname",
    "client",
    "clientname",
    "organization",
    "organisation",
    "account",
    "accountname",
    "business",
    "businessname",
  ],
  [ImportField.BillingEmail]: ["billingemail", "invoiceemail"],
  [ImportField.AddressLine1]: ["address", "addressline1", "address1", "street", "streetaddress"],
  [ImportField.AddressLine2]: ["addressline2", "address2", "suite", "unit"],
  [ImportField.City]: ["city", "town"],
  [ImportField.Region]: ["state", "region", "province", "stateorregion", "stateprovince"],
  [ImportField.PostalCode]: ["zip", "zipcode", "postalcode", "postcode"],
  [ImportField.Country]: ["country"],
  [ImportField.Lifecycle]: ["status", "lifecycle", "lifecyclestage", "stage", "type"],
  [ImportField.Note]: ["note", "notes", "description", "comments"],
  [ImportField.ContactName]: [
    "contact",
    "contactname",
    "fullname",
    "person",
    "personname",
    "primarycontact",
  ],
  [ImportField.ContactFirstName]: ["firstname", "first", "givenname"],
  [ImportField.ContactLastName]: ["lastname", "last", "surname", "familyname"],
  [ImportField.ContactTitle]: ["title", "jobtitle", "role", "position"],
  [ImportField.ContactEmail]: ["email", "emailaddress", "contactemail", "workemail", "primarycontactemail"],
  [ImportField.ContactPhone]: ["phone", "phonenumber", "mobile", "telephone", "tel", "contactphone", "workphone"],
};

/* A heading as the table above holds it. */
function plain(heading: string): string {
  return heading.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * The field of each heading of a file, or null for a heading that names
 * none. A field is matched once, by the first heading that names it. A
 * heading "Name" is the client's name in a file with no other heading for
 * it, and the contact's name in a file that has one.
 */
export function matchFields(headers: string[]): (ImportField | null)[] {
  const taken = new Set<ImportField>();

  const fields = headers.map((header) => {
    const field = IMPORT_FIELDS.find((each) => !taken.has(each) && HEADINGS[each].includes(plain(header)));

    if (field) {
      taken.add(field);
    }

    return field ?? null;
  });

  const named = headers.findIndex((header, at) => fields[at] === null && plain(header) === "name");

  if (named >= 0) {
    const field = taken.has(ImportField.ClientName) ? ImportField.ContactName : ImportField.ClientName;

    if (!taken.has(field)) {
      fields[named] = field;
    }
  }

  return fields;
}

/* The fields a request gives for a file's columns: one for each column, a
   field no more than once, and anything that is not a field as null. */
function checkedFields(given: (ImportField | null)[], columns: number): (ImportField | null)[] {
  const taken = new Set<ImportField>();
  const fields: (ImportField | null)[] = [];

  for (let at = 0; at < columns; at++) {
    const field = IMPORT_FIELDS.find((each) => each === given[at]) ?? null;

    if (field === null || taken.has(field)) {
      fields.push(null);
    } else {
      taken.add(field);
      fields.push(field);
    }
  }

  return fields;
}

/* The lifecycle a cell of the file names: its label or its plural, whatever
   its capitals. Null for any other text. */
function lifecycleOf(text: string): ClientLifecycle | null {
  const word = text.toLowerCase().replace(/s$/, "");

  return CLIENT_LIFECYCLES.find((each) => each === word) ?? null;
}

/* A client the file names that the business does not have yet. */
interface PlannedClient {
  /** The name in lower case, which the file's rows and the database find it by. */
  key: string;
  name: string;
  billingEmail: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country: string | null;
  lifecycle: ClientLifecycle;
  note: string | null;
}

/* A contact the import adds. */
interface PlannedContact {
  clientKey: string;
  name: string;
  title: string | null;
  email: string | null;
  phone: string | null;
  isPrimary: boolean;
}

/* What importing a file does, before any of it is written. */
interface Plan {
  columns: ImportColumn[];
  records: string[][];
  clients: PlannedClient[];
  contacts: PlannedContact[];

  /** The id of each client the business already has, by its name in lower case. */
  existing: Map<string, string>;
  counts: ImportCounts;
  problems: ImportProblem[];
  ready: boolean;
}

/* One row of the file as its matched columns give it. */
interface ReadRow {
  row: number;
  values: Partial<Record<ImportField, string>>;
}

function megabytes(bytes: number): string {
  return `${Math.round(bytes / 100_000) / 10} MB`;
}

/* The records of a file. Refuses a file that is too large, is not text, or
   has no row under its heading row. */
function recordsOf(file: File): string[][] {
  const data = file?.data;

  if (!(data instanceof Uint8Array)) {
    throw refusal("Choose a CSV file to import.");
  }

  if (data.length > IMPORT_MAX_BYTES) {
    throw refusal(
      `This file is ${megabytes(data.length)}, and the largest file an import takes is ` +
        `${megabytes(IMPORT_MAX_BYTES)}. Split it into smaller files and import each one.`,
    );
  }

  if (data.includes(0)) {
    throw refusal(
      "This file is not a CSV file. In a spreadsheet, save the sheet as CSV and import that file.",
    );
  }

  const records = parseCsv(new TextDecoder("utf-8").decode(data));

  if (records.length < 2) {
    throw refusal("This file has no rows under its heading row, so there is nothing to import.");
  }

  return records;
}

function valueOrNull(value: string | undefined): string | null {
  return value ? value : null;
}

/* The name of the person a row names: its full name, or its first and last
   names. */
function contactNameOf(values: ReadRow["values"]): string {
  const full = values[ImportField.ContactName] ?? "";

  if (full !== "") {
    return full;
  }

  const first = values[ImportField.ContactFirstName] ?? "";
  const last = values[ImportField.ContactLastName] ?? "";

  return `${first} ${last}`.trim();
}

/* The first thing wrong with a row, or null. */
function problemOf(read: ReadRow): ImportProblem | null {
  const values = read.values;
  const problem = (reason: ImportProblemReason, value: string = ""): ImportProblem => {
    return { row: read.row, reason, value };
  };

  if (!values[ImportField.ClientName]) {
    return problem(ImportProblemReason.NoClientName);
  }

  const billingEmail = values[ImportField.BillingEmail] ?? "";

  if (billingEmail !== "" && !isEmailAddress(billingEmail)) {
    return problem(ImportProblemReason.BadEmail, billingEmail);
  }

  const lifecycle = values[ImportField.Lifecycle] ?? "";

  if (lifecycle !== "" && lifecycleOf(lifecycle) === null) {
    return problem(ImportProblemReason.BadLifecycle, lifecycle);
  }

  const email = values[ImportField.ContactEmail] ?? "";

  if (email !== "" && !isEmailAddress(email)) {
    return problem(ImportProblemReason.BadEmail, email);
  }

  const hasContact =
    email !== "" || !!values[ImportField.ContactTitle] || !!values[ImportField.ContactPhone];

  if (hasContact && contactNameOf(values) === "") {
    return problem(ImportProblemReason.NoContactName);
  }

  return null;
}

/* The id of each client the business has among the names, by the name in
   lower case. */
function existingClients(keys: string[]): Map<string, string> {
  const found = new Map<string, string>();

  if (keys.length === 0) {
    return found;
  }

  const rows = db.query<{ id: string; key: string }>`
    select
      id,
      lower(name) as key
    from workClients.clients
    where lower(name) = any(${keys}::text[])
  `.all();

  for (const row of rows) {
    found.set(row.key, row.id);
  }

  return found;
}

/* The emails among the given ones, in lower case, that a contact has. */
function existingEmails(emails: string[]): Set<string> {
  if (emails.length === 0) {
    return new Set();
  }

  const rows = db.query<{ email: string }>`
    select distinct lower(email) as email
    from workClients.contacts
    where lower(email) = any(${emails}::text[])
  `.all();

  return new Set(rows.map((row) => row.email));
}

/* The contacts of the given clients as "client id, name in lower case". A
   person with no email is found by these. */
function existingNames(clientIds: string[]): Set<string> {
  if (clientIds.length === 0) {
    return new Set();
  }

  const rows = db.query<{ clientId: string; name: string }>`
    select
      clientId,
      lower(name) as name
    from workClients.contacts
    where clientId = any(${clientIds}::uuid[])
  `.all();

  return new Set(rows.map((row) => `${row.clientId} ${row.name}`));
}

/* Reads a file and decides what importing it does: which clients and
   contacts are new, which the business has, and which rows are left out.
   It runs three queries whatever the size of the file, and writes nothing. */
function planOf(file: File, request: ImportRequest): Plan {
  const records = recordsOf(file);
  const headers = records[0];
  const given = request?.fields ?? null;
  const fields = given === null ? matchFields(headers) : checkedFields(given, headers.length);
  const lifecycle = CLIENT_LIFECYCLES.find((each) => each === request?.lifecycle) ?? ClientLifecycle.Customer;
  const columns = headers.map((header, id) => ({ id, header, field: fields[id] }));
  const ready = fields.includes(ImportField.ClientName);
  const problems: ImportProblem[] = [];
  const good: ReadRow[] = [];

  for (let at = 1; ready && at < records.length; at++) {
    const read: ReadRow = { row: at + 1, values: {} };

    fields.forEach((field, column) => {
      if (field !== null) {
        read.values[field] = records[at][column] ?? "";
      }
    });

    const problem = problemOf(read);

    if (problem) {
      problems.push(problem);
    } else {
      good.push(read);
    }
  }

  const keyOf = (read: ReadRow): string => (read.values[ImportField.ClientName] ?? "").toLowerCase();
  const emailOf = (read: ReadRow): string => (read.values[ImportField.ContactEmail] ?? "").toLowerCase();
  const existing = existingClients([...new Set(good.map(keyOf))]);
  const emails = existingEmails([...new Set(good.map(emailOf).filter((email) => email !== ""))]);
  const names = existingNames([...new Set(existing.values())]);
  const planned = new Map<string, PlannedClient>();
  const found = new Set<string>();
  const contacts: PlannedContact[] = [];
  const withContact = new Set<string>();
  let contactsFound = 0;

  for (const read of good) {
    const values = read.values;
    const key = keyOf(read);
    const clientId = existing.get(key) ?? null;

    if (clientId !== null) {
      found.add(key);
    } else if (!planned.has(key)) {
      planned.set(key, {
        key,
        name: values[ImportField.ClientName] ?? "",
        billingEmail: valueOrNull(values[ImportField.BillingEmail]),
        addressLine1: valueOrNull(values[ImportField.AddressLine1]),
        addressLine2: valueOrNull(values[ImportField.AddressLine2]),
        city: valueOrNull(values[ImportField.City]),
        region: valueOrNull(values[ImportField.Region]),
        postalCode: valueOrNull(values[ImportField.PostalCode]),
        country: valueOrNull(values[ImportField.Country]),
        lifecycle: lifecycleOf(values[ImportField.Lifecycle] ?? "") ?? lifecycle,
        note: valueOrNull(values[ImportField.Note]),
      });
    }

    const name = contactNameOf(values);

    if (name === "") {
      continue;
    }

    const email = emailOf(read);
    const nameKey = `${clientId ?? key} ${name.toLowerCase()}`;
    const known = email !== "" ? emails.has(email) : names.has(nameKey);

    if (known) {
      contactsFound++;

      continue;
    }

    // A person later in the file with this email, or with this name at this
    // client and no email, is the same person.
    if (email !== "") {
      emails.add(email);
    }

    names.add(nameKey);

    contacts.push({
      clientKey: key,
      name,
      title: valueOrNull(values[ImportField.ContactTitle]),
      email: valueOrNull(values[ImportField.ContactEmail]),
      phone: valueOrNull(values[ImportField.ContactPhone]),
      isPrimary: clientId === null && !withContact.has(key),
    });

    withContact.add(key);
  }

  return {
    columns,
    records,
    clients: [...planned.values()],
    contacts,
    existing,
    counts: {
      rows: records.length - 1,
      clientsAdded: planned.size,
      clientsFound: found.size,
      contactsAdded: contacts.length,
      contactsFound,
      problems: problems.length,
    },
    problems: problems.slice(0, PREVIEW_PROBLEMS),
    ready,
  };
}

/**
 * Reads a CSV file and returns what importing it would do, and writes
 * nothing: the file's columns with the field each is matched to, its first
 * rows, how many clients and contacts it adds, how many it already has, and
 * the rows it leaves out. A request with `fields` of null matches the
 * columns by their headings. Throws a ValidationError with a sentence for
 * a file over IMPORT_MAX_BYTES, a file that is not text and a file with no
 * rows.
 *
 * @rpc
 */
export function previewImport(file: File, request: ImportRequest): ImportPreview {
  authorize(WorkClientsAction.Import);

  const plan = planOf(file, request);

  return {
    columns: plan.columns,
    rows: plan.records.slice(1, 1 + PREVIEW_ROWS).map((cells, id) => ({ id, cells })),
    counts: plan.counts,
    problems: plan.problems,
    ready: plan.ready,
  };
}

/* Adds the planned clients in one statement, and returns the id of each by
   its name in lower case. */
function insertClients(clients: PlannedClient[]): Map<string, string> {
  const ids = new Map<string, string>();

  if (clients.length === 0) {
    return ids;
  }

  const rows = clients.map((client) => [
    client.name,
    client.billingEmail,
    client.addressLine1,
    client.addressLine2,
    client.city,
    client.region,
    client.postalCode,
    client.country,
    client.lifecycle,
    client.note,
  ]);

  const added = db.query<{ id: string; key: string }>`
    insert into workClients.clients (
      name,
      billingEmail,
      addressLine1,
      addressLine2,
      city,
      region,
      postalCode,
      country,
      defaultRateCents,
      lifecycle,
      note
    )
    select
      e->>0,
      e->>1,
      e->>2,
      e->>3,
      e->>4,
      e->>5,
      e->>6,
      e->>7,
      0,
      e->>8,
      e->>9
    from json_array_elements(${JSON.stringify(rows)}::json) e
    returning
      id,
      lower(name) as key
  `.all();

  for (const row of added) {
    ids.set(row.key, row.id);
  }

  return ids;
}

/* Adds the planned contacts in one statement. ids is the id of each client
   by its name in lower case. */
function insertContacts(contacts: PlannedContact[], ids: Map<string, string>): void {
  if (contacts.length === 0) {
    return;
  }

  const rows = contacts.map((contact) => [
    ids.get(contact.clientKey) ?? null,
    contact.name,
    contact.title,
    contact.email,
    contact.phone,
    contact.isPrimary,
  ]);

  db.query`
    insert into workClients.contacts (
      clientId,
      name,
      title,
      email,
      phone,
      isPrimary
    )
    select
      (e->>0)::uuid,
      e->>1,
      e->>2,
      e->>3,
      e->>4,
      (e->>5)::boolean
    from json_array_elements(${JSON.stringify(rows)}::json) e
  `;
}

/**
 * Imports a CSV file: adds each client the business does not have by name,
 * and each person it does not have by email, or by name at the same client
 * when the row has no email. A client the business has keeps its own
 * values and gets the file's new people. A row that cannot be read is left
 * out and returned in `problems`. Everything is written in one database
 * transaction with the onSaved hook called for each client added, so an
 * error or a hook that throws leaves nothing. Returns the counts of what
 * it wrote.
 *
 * @rpc
 */
export function importFile(file: File, request: ImportRequest): ImportResult {
  authorize(WorkClientsAction.Import);

  return db.tx(() => {
    // One import at a time: a second import of the same file waits, then
    // finds every client and person of the first already there.
    db.query`
      select pg_advisory_xact_lock(hashtext('workClients.import'))
    `;

    const plan = planOf(file, request);

    if (!plan.ready) {
      throw refusal("Match one column to the name before importing.");
    }

    // A person the file adds to a client the business already has changes
    // that client, so the hook is asked for Manage about each such client,
    // read from the database. One refusal stops the import and nothing is
    // written.
    const joined = new Set<string>();

    for (const contact of plan.contacts) {
      const id = plan.existing.get(contact.clientKey);

      if (id !== undefined && !joined.has(id)) {
        joined.add(id);
        authorize(WorkClientsAction.Manage, storedClient(id));
      }
    }

    const added = insertClients(plan.clients);

    insertContacts(plan.contacts, new Map([...plan.existing, ...added]));
    reportAdded([...added.values()]);

    return { counts: plan.counts, problems: plan.problems };
  });
}
