import { Request, Response } from "@elements/app";
import { allowed, authorize } from "../../configure";
import {
  ContactRow,
  Owner,
  PageOptions,
  WorkClientsAction,
  Words,
  capitalized,
  lastPage,
  pageNumber,
} from "../../models";
import { listOwner, ownerView, shownOf } from "../../page-options";
import { ContactPage, ContactSearch, contactSearchOf, listContactsPage } from "../../services";

/** How many contacts one page of the list shows. */
export const CONTACTS_PAGE_SIZE = 50;

/**
 * The links of the contacts page, which the app's page passes to the
 * template as `links`.
 */
export interface ContactsLinks {
  /** The address of the page of the contact with this id. */
  contact: (id: string) => string;

  /** The address of the page of the client with this id. */
  client: (id: string) => string;

  /**
   * The address of the app's import page. null when the app has none, and
   * the page then has no Import button.
   */
  import: string | null;
}

/** What the contacts page shows. */
export interface ContactsData {
  /** The page's title, for the app's <title> and the page's heading: the words' contacts. */
  title: string;

  /** The nouns of the page, from the options of the app's page. */
  words: Words;

  /** The text the listed contacts hold in their name, title, email or client's name, from the query's q. */
  query: string;

  /** Whose clients' contacts are listed, from the query's owner: a user's id, "me", "none", or "". */
  owner: string;

  /** True when the app's page gave a default owner. The page's links then write "owner=" for everyone's. */
  namesOwner: boolean;

  /** The page of the list, from the query's page, counted from 1. */
  page: number;

  /** The most contacts on one page. */
  pageSize: number;

  /** How many contacts the search matches, on every page together. */
  total: number;

  /** The contacts of this page, by name, each with its client's name and owner. */
  contacts: ContactRow[];

  /** The people who can own a client, from the app's users hook. */
  owners: Owner[];

  /** False when the app passed no users hook. The page then has no owner column and no owner filter. */
  hasOwners: boolean;

  /** Whether the owner filter offers "Mine". */
  hasMine: boolean;

  /** Whether the app's authorize hook allows Export. When false the page has no Export button. */
  canExport: boolean;

  /** Whether the app's authorize hook allows Import. When false the page has no Import button. */
  canImport: boolean;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function readPage(search: ContactSearch, page: number): ContactPage {
  return listContactsPage(search, CONTACTS_PAGE_SIZE, (page - 1) * CONTACTS_PAGE_SIZE);
}

/**
 * Loads the contacts page: one page of the contacts of every client that is
 * not archived, by name. It reads the text of the search from the query's
 * q, whose clients they belong to from owner, and the page from page. It
 * has a route's signature, so an app's route passes its own req and res,
 * and options for the page's words.
 *
 * @server
 */
export default function load(req: Request, res: Response, options: PageOptions = {}): ContactsData {
  authorize(WorkClientsAction.Read);

  const shown = shownOf(options);
  const owners = ownerView();
  const query = text(req.query?.q);
  const { owner, namesOwner } = listOwner(req.query?.owner, options, owners);
  const search = contactSearchOf({ query, owner });
  let page = pageNumber(req.query?.page);
  let list = readPage(search, page);

  // A page past the last one, as an old link can ask for, shows the last.
  if (list.contacts.length === 0 && list.total > 0) {
    page = lastPage(list.total, CONTACTS_PAGE_SIZE);
    list = readPage(search, page);
  }

  return {
    title: capitalized(shown.words.contacts),
    words: shown.words,
    query,
    owner,
    namesOwner,
    page,
    pageSize: CONTACTS_PAGE_SIZE,
    total: list.total,
    contacts: list.contacts,
    owners: owners.owners,
    hasOwners: owners.hasOwners,
    hasMine: owners.hasMine,
    canExport: allowed(WorkClientsAction.Export),
    canImport: allowed(WorkClientsAction.Import),
  };
}
