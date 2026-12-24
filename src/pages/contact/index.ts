import { NotFoundError, Request, Response } from "@elements/app";
import { allowed, authorize } from "../../configure";
import { Client, Contact, Owner, PageOptions, WorkClientsAction, Words } from "../../models";
import { ownerView, shownOf } from "../../page-options";
import {
  clientWithoutRate,
  findClient,
  findContact,
  isId,
  listContacts,
  storedClientOfContact,
} from "../../services";

/**
 * The links of the page of one contact, which the app's page passes to the
 * template as `links`.
 */
export interface ContactLinks {
  /** The address of the contacts page, for the link back to the list. */
  contacts: string;

  /** The address of the page of the client with this id. */
  client: (id: string) => string;

  /** The address of the page of the contact with this id, for the other people at the client. */
  contact: (id: string) => string;
}

/** What the page of one contact shows. */
export interface ContactData {
  /** The page's title, for the app's <title>: the contact's name. */
  title: string;

  /** The nouns of the page, from the options of the app's page. */
  words: Words;
  contact: Contact;

  /** The contact's client, with a default rate of 0: the page shows no rate. */
  client: Client;

  /** The other contacts of the client: the primary contact first, then by name. */
  others: Contact[];

  /** The people who can own a client, from the app's users hook. */
  owners: Owner[];

  /** False when the app passed no users hook. The page then shows no owner. */
  hasOwners: boolean;

  /** Whether the app's authorize hook allows Manage. When false the page has no Edit and no Remove. */
  canManage: boolean;
}

/**
 * Loads the page of the contact whose id is `req.params.id`, so an app's
 * route for it has an `:id`. It throws a NotFoundError when no contact has
 * the id. It has a route's signature, so an app's route passes its own req
 * and res, and options for the page's words.
 *
 * @server
 */
export default function load(req: Request, res: Response, options: PageOptions = {}): ContactData {
  const id: unknown = req.params?.id;

  // A value that is not the text of an id names no contact, and the hook
  // is not asked about it.
  if (!isId(id)) {
    throw new NotFoundError("No contact has that id.");
  }

  const stored = storedClientOfContact(id);

  // The hook is asked about the stored contact's client, and about no
  // client when no contact has the id.
  authorize(WorkClientsAction.Read, stored);

  const shown = shownOf(options);
  const contact = findContact(id);
  const client = stored ?? findClient(contact.clientId);
  const owners = ownerView();

  return {
    title: contact.name,
    words: shown.words,
    contact,
    client: clientWithoutRate(client),
    others: listContacts(contact.clientId).filter((each) => each.id !== contact.id),
    owners: owners.owners,
    hasOwners: owners.hasOwners,
    canManage: allowed(WorkClientsAction.Manage, client),
  };
}
