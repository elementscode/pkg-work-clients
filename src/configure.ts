import { AuthError, ForbiddenError } from "@elements/app";
import {
  Client,
  ClientAmounts,
  ClientSection,
  Lead,
  Owner,
  ProposedClient,
  WorkClientsAction,
  WorkClientsRequest,
} from "./models";

/**
 * Plain values from the app's config.jsoc, passed as `config.workClients`.
 */
export interface WorkClientsOptions {
  /** The currency of every rate and amount, as an ISO 4217 code such as "USD". */
  currency?: string;
}

/**
 * Functions the app passes to the package. A name starting with `on` is an
 * event the package reports, called inside the package's own `db.tx()`, so
 * the hook's writes commit with the client and a throw rolls back both. A
 * plain verb is a function the app supplies. A hook may return a promise, as
 * a function that reads the app's database does.
 */
export interface WorkClientsHooks {
  /**
   * Decides whether the current session may take the action. It returns
   * true to allow it. Any other answer refuses: false, nothing, or no
   * `authorize` passed. It may also throw to refuse, such as an AuthError
   * that sends a signed-out person to sign in, and that error is thrown on
   * unchanged. Every page's load function and every `@rpc` function of the
   * package calls it first with the action the function performs, and waits
   * for a promise it returns. A page's load function also asks it for
   * ReadAmounts and Manage, and an answer that is not true for either
   * leaves the rates, the amounts or the buttons out of the page.
   *
   * `about` is what the request reads or changes. `about.userId` is the
   * current user, from the currentUserId hook. `about.client` is the stored
   * client, read by its id, for a request about one client or one of its
   * contacts, so `about.client.ownerUserId === about.userId` is "their own
   * client". For a stored client it is never built from the values the
   * browser sent. For a client saveClient is about to add it is that
   * client as it would be stored, with the owner and the lifecycle the
   * person gave it and a null `id`, so the hook decides who may add a
   * client for which owner. It is null for a request about no client: a
   * list, an export, an import and createLead.
   */
  authorize?: (action: WorkClientsAction, about: WorkClientsRequest) => boolean | Promise<boolean>;

  /**
   * What each client owes on invoices and the value of its unbilled work,
   * which the app adds up from other packages. With a clientId it returns
   * that client's one row. The pages show a dash for a client it returns no
   * row for and leave that client out of the totals, so a hook can return
   * no rows for a person who may not see money. A row with 0 shows $0.00.
   * With no hook, the pages show a dash in place of every amount.
   */
  amounts?: (clientId?: string) => ClientAmounts[] | Promise<ClientAmounts[]>;

  /**
   * The sections the app adds to a client's page, in the order the page
   * shows them: the client's projects, its unbilled work, its invoices.
   */
  sections?: (client: Client) => ClientSection[] | Promise<ClientSection[]>;

  /**
   * A client was added, changed, archived or restored, or its lifecycle or
   * its owner was set. `client` is the row as it was written.
   */
  onSaved?: (client: Client) => unknown;

  /**
   * The people at the business who can own a client, each with the id of
   * the app's user and a name. With no hook a client has no owner, and the
   * pages show no owner and no owner filter.
   */
  users?: () => Owner[] | Promise<Owner[]>;

  /**
   * The id of the current user: who "Mine" is in the owner filter. Null, or
   * no hook, is nobody, and the filter then has no "Mine".
   */
  currentUserId?: () => string | null | Promise<string | null>;

  /**
   * createLead() added a lead: `lead.client` and `lead.contact` are the new
   * client and its contact. `lead.match` is a stored client the lead may
   * belong to, by the company's name or the person's email, to which
   * nothing was written. It is called inside createLead's
   * `db.tx()`, so an app can write the note to its own timeline or send
   * someone an email, and a throw undoes the lead.
   */
  onLead?: (lead: Lead) => unknown;
}

const DEFAULTS: Required<WorkClientsOptions> = {
  currency: "USD",
};

/*
 * The actions the app's hook is asked about for a person who is not signed
 * in. CreateLead is the one: an app's public enquiry form calls createLead()
 * for a visitor, and the function adds a new lead and changes no stored
 * client. Every other action is refused for nobody before the hook is asked.
 */
const PUBLIC_ACTIONS: WorkClientsAction[] = [WorkClientsAction.CreateLead];

let options: Required<WorkClientsOptions> = DEFAULTS;

let hooks: WorkClientsHooks = {};

/**
 * Sets the options and hooks. Call it in the app's setup/packages.ts, which
 * the web server, the job worker and tests all run.
 *
 * @server
 */
export function configure(opts?: WorkClientsOptions, fns?: WorkClientsHooks): void {
  options = { ...DEFAULTS, ...opts };
  hooks = { ...fns };
}

/** @server */
export function workClientsOptions(): Required<WorkClientsOptions> {
  return options;
}

/** @server */
export function workClientsHooks(): WorkClientsHooks {
  return hooks;
}

/* What a function says when it is called and not the async one its
   `@redirect` build tag names. The build sends every call to the async one. */
function redirected(name: string): Error {
  return new Error(`@elements/work-clients: ${name}() is called through ${name}Async().`);
}

/**
 * Throws unless the app's `authorize` hook returns true for the action.
 * The package decides: no hook, false, nothing or any other answer is a
 * ForbiddenError, and nobody signed in is an AuthError for every action
 * but CreateLead. The hook's promise is waited for, and an error the hook
 * throws is thrown on unchanged. `client` is the stored client the request
 * reads or changes, which the caller read by its id, the client a person is
 * about to add, or null for a request about no client. The hook is given it with the current user's id.
 *
 * @server
 * @redirect to=authorizeAsync
 */
export function authorize(action: WorkClientsAction, client: Client | ProposedClient | null = null): void {
  throw redirected("authorize");
}

/** @server */
export async function authorizeAsync(action: WorkClientsAction, client: Client | ProposedClient | null = null): Promise<void> {
  if (!hooks.authorize) {
    throw new ForbiddenError(
      "@elements/work-clients: pass an authorize function to workClients.configure() to allow access.",
    );
  }

  const about: WorkClientsRequest = { userId: await readCurrentUserIdAsync(), client };

  // Nobody is signed in: the package refuses with the error a missing sign
  // in gives, which the app answers with its sign-in page, and the hook is
  // not asked.
  if (about.userId === null && !PUBLIC_ACTIONS.includes(action)) {
    throw new AuthError();
  }

  const answer: unknown = await hooks.authorize(action, about);

  if (answer !== true) {
    throw new ForbiddenError();
  }
}

/**
 * Whether the app's `authorize` hook returns true for the action. A page
 * asks it to decide what to show, such as rates and amounts for the
 * ReadAmounts action, after its own action was authorized. Only true is
 * yes. It waits for a promise the hook returns, so a hook that answers
 * false later, or rejects later with a ForbiddenError, answers false.
 * `client` is the stored client the page is about, as authorize() takes it.
 *
 * @server
 */
export function allowed(action: WorkClientsAction, client: Client | ProposedClient | null = null): boolean {
  try {
    authorize(action, client);

    return true;
  } catch (err) {
    if (err instanceof ForbiddenError || err instanceof AuthError) {
      return false;
    }

    throw err;
  }
}

/**
 * Reports a written client to the app's `onSaved` hook and waits for it.
 * The caller is inside a db.tx(), so a throw in the hook rolls the write
 * back. Returns the client.
 *
 * @server
 * @redirect to=reportSavedAsync
 */
export function reportSaved(client: Client): Client {
  throw redirected("reportSaved");
}

/** @server */
export async function reportSavedAsync(client: Client): Promise<Client> {
  if (hooks.onSaved) {
    await hooks.onSaved(client);
  }

  return client;
}

/**
 * The rows of the app's `amounts` hook: every client's with no clientId,
 * that client's one row with one. No rows when the app passed no hook.
 *
 * @server
 * @redirect to=readAmountsAsync
 */
export function readAmounts(clientId?: string): ClientAmounts[] {
  throw redirected("readAmounts");
}

/** @server */
export async function readAmountsAsync(clientId?: string): Promise<ClientAmounts[]> {
  return hooks.amounts ? await hooks.amounts(clientId) : [];
}

/**
 * The sections the app's `sections` hook adds to a client's page. None
 * when the app passed no hook.
 *
 * @server
 * @redirect to=readSectionsAsync
 */
export function readSections(client: Client): ClientSection[] {
  throw redirected("readSections");
}

/** @server */
export async function readSectionsAsync(client: Client): Promise<ClientSection[]> {
  return hooks.sections ? await hooks.sections(client) : [];
}

/**
 * The people who can own a client, from the app's `users` hook. None when
 * the app passed no hook.
 *
 * @server
 * @redirect to=readOwnersAsync
 */
export function readOwners(): Owner[] {
  throw redirected("readOwners");
}

/** @server */
export async function readOwnersAsync(): Promise<Owner[]> {
  return hooks.users ? await hooks.users() : [];
}

/**
 * The id of the current user from the app's `currentUserId` hook, or null
 * when it answers nobody or the app passed no hook.
 *
 * @server
 * @redirect to=readCurrentUserIdAsync
 */
export function readCurrentUserId(): string | null {
  throw redirected("readCurrentUserId");
}

/** @server */
export async function readCurrentUserIdAsync(): Promise<string | null> {
  return hooks.currentUserId ? ((await hooks.currentUserId()) ?? null) : null;
}

/**
 * Reports a lead to the app's `onLead` hook and waits for it. The caller is
 * inside a db.tx(), so a throw in the hook rolls the lead back. Returns the
 * lead.
 *
 * @server
 * @redirect to=reportLeadAsync
 */
export function reportLead(lead: Lead): Lead {
  throw redirected("reportLead");
}

/** @server */
export async function reportLeadAsync(lead: Lead): Promise<Lead> {
  if (hooks.onLead) {
    await hooks.onLead(lead);
  }

  return lead;
}
