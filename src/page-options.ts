import { readCurrentUserId, readOwners } from "./configure";
import { CLIENT_WORDS, OWNER_ME, OWNER_NONE, Owner, PageOptions, Words } from "./models";
import { hasOwners } from "./services";

/** What a page's options come to once each has its default. */
export interface Shown {
  words: Words;
  billing: boolean;
}

/** The options an app's page gave, each with its default when left out. */
export function shownOf(options: PageOptions | undefined): Shown {
  return {
    words: { ...CLIENT_WORDS, ...options?.words },
    billing: options?.billing !== false,
  };
}

/** What a page knows of owners, from the app's users and currentUserId hooks. */
export interface OwnerView {
  /** The people who can own a client. Empty with no users hook. */
  owners: Owner[];

  /** False when the app passed no users hook. The page then shows no owner. */
  hasOwners: boolean;

  /** Whether the app's currentUserId hook names a user, so the owner filter has "Mine". */
  hasMine: boolean;

  /**
   * The owner the form that adds a client opens with: the current user's id
   * when that user is one of the owners, else "" for nobody.
   */
  newClientOwner: string;
}

/**
 * The owners and whether there is a current user, read from the app's
 * hooks. Neither hook is asked when the app passed no users hook.
 *
 * @server
 */
export function ownerView(): OwnerView {
  if (!hasOwners()) {
    return { owners: [], hasOwners: false, hasMine: false, newClientOwner: "" };
  }

  const owners = readOwners();
  const userId = readCurrentUserId();

  return {
    owners,
    hasOwners: true,
    hasMine: userId !== null,
    newClientOwner: owners.find((owner) => owner.id === userId)?.id ?? "",
  };
}

/**
 * The owner a ?owner= value names: "me", "none" or the id of one of the
 * owners. "" for any other value, and for every value when the app has no
 * users hook.
 */
export function parseOwner(value: unknown, view: OwnerView): string {
  if (!view.hasOwners || typeof value !== "string") {
    return "";
  }

  if (value === OWNER_NONE || (value === OWNER_ME && view.hasMine)) {
    return value;
  }

  return view.owners.some((owner) => owner.id === value) ? value : "";
}

/** Whose rows a list page shows, and whether its links name the owner. */
export interface ListOwner {
  /** A user's id, "me", "none", or "" for every owner. */
  owner: string;

  /**
   * True when the app's page gave a default owner. The page's links then
   * write "owner=" for every owner, so the default is not applied to them.
   */
  namesOwner: boolean;
}

/**
 * The owner a list page shows: the one the address names with ?owner=,
 * where an empty value is every owner, and with no ?owner= the default
 * owner the app's page gave in its options.
 */
export function listOwner(value: unknown, options: PageOptions | undefined, view: OwnerView): ListOwner {
  const byDefault = parseOwner(options?.defaultOwner, view);

  return {
    owner: value === undefined ? byDefault : parseOwner(value, view),
    namesOwner: byDefault !== "",
  };
}

/** The choices of a page's owner select, as NativeSelect takes them. */
export function ownerFilterChoices(view: Pick<OwnerView, "owners" | "hasMine">): { value: string; label: string }[] {
  const choices = [{ value: "", label: "Any owner" }];

  if (view.hasMine) {
    choices.push({ value: OWNER_ME, label: "Mine" });
  }

  choices.push({ value: OWNER_NONE, label: "No owner" });

  return [...choices, ...view.owners.map((owner) => ({ value: owner.id, label: owner.name }))];
}
