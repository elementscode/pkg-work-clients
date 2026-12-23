import { ForbiddenError } from "@elements/app";
import { Client, ClientAmounts, ClientSection, WorkClientsAction } from "./models";

/**
 * Plain values from the app's config.jsoc, passed as `config.workClients`.
 */
export interface WorkClientsOptions {
  /** The path the app routes the clients page at. Links in the pages start with it. */
  path?: string;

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
   */
  authorize?: (action: WorkClientsAction) => boolean | Promise<boolean>;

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
   * A client was added, changed, archived or restored. `client` is the row
   * as it was written.
   */
  onSaved?: (client: Client) => unknown;
}

const DEFAULTS: Required<WorkClientsOptions> = {
  path: "/clients",
  currency: "USD",
};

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
 * ForbiddenError. The hook's promise is waited for, and an error the hook
 * throws is thrown on unchanged.
 *
 * @server
 * @redirect to=authorizeAsync
 */
export function authorize(action: WorkClientsAction): void {
  throw redirected("authorize");
}

/** @server */
export async function authorizeAsync(action: WorkClientsAction): Promise<void> {
  if (!hooks.authorize) {
    throw new ForbiddenError(
      "@elements/work-clients: pass an authorize function to workClients.configure() to allow access.",
    );
  }

  const answer: unknown = await hooks.authorize(action);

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
 *
 * @server
 */
export function allowed(action: WorkClientsAction): boolean {
  try {
    authorize(action);

    return true;
  } catch (err) {
    if (err instanceof ForbiddenError) {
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
