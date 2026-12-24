import { FieldErrors } from "@elements/app";
import {
  Client,
  ClientLifecycle,
  Contact,
  NewClient,
  NewContact,
  parseLifecycle,
  toCents,
  toDollars,
} from "./models";

/**
 * The fields of the client form as a person types them. rate is the hourly
 * rate in dollars and terms the days to pay, both as text. With an id the
 * form changes that client.
 */
export interface ClientFormState {
  id: string;
  name: string;
  billingEmail: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  region: string;
  postalCode: string;
  country: string;
  rate: string;
  terms: string;

  /** The lifecycle chosen, such as "customer". */
  lifecycle: string;

  /** The id of the owner chosen, or "" for nobody. */
  ownerUserId: string;
  note: string;

  /** Whether the dialog that holds the form is open. */
  open: boolean;

  /** True from the click on the save button until the server answers. */
  saving: boolean;

  /** The messages of the last save, by the field of NewClient each is about. */
  errors: FieldErrors<NewClient>;

  /** A message of the last save that is about no field, such as a refusal. */
  error: string;
}

/**
 * The form that adds a client: no rate yet, 30 days to pay, and the
 * customer lifecycle and no owner unless another is given. ownerUserId is
 * the id of the owner the form opens with.
 */
export function blankClientForm(
  lifecycle: ClientLifecycle = ClientLifecycle.Customer,
  ownerUserId: string = "",
): ClientFormState {
  return {
    id: "",
    name: "",
    billingEmail: "",
    addressLine1: "",
    addressLine2: "",
    city: "",
    region: "",
    postalCode: "",
    country: "",
    rate: "",
    terms: "30",
    lifecycle,
    ownerUserId,
    note: "",
    open: false,
    saving: false,
    errors: {},
    error: "",
  };
}

/** The form that changes a client, filled in with what the client has. */
export function clientFormOf(client: Client): ClientFormState {
  return {
    ...blankClientForm(),
    id: client.id,
    name: client.name,
    billingEmail: client.billingEmail ?? "",
    addressLine1: client.addressLine1 ?? "",
    addressLine2: client.addressLine2 ?? "",
    city: client.city ?? "",
    region: client.region ?? "",
    postalCode: client.postalCode ?? "",
    country: client.country ?? "",
    rate: toDollars(client.defaultRateCents).toFixed(2),
    terms: String(client.paymentTermsDays),
    lifecycle: client.lifecycle,
    ownerUserId: client.ownerUserId ?? "",
    note: client.note ?? "",
  };
}

/* A value saveClient refuses with a message for its field. */
const NOT_A_NUMBER = -1;

/* The number a person typed, without a currency sign, commas or spaces.
   NOT_A_NUMBER when what is left is empty or is not a number. */
function typedNumber(text: string): number {
  const digits = String(text ?? "").replace(/[$,\s]/g, "");
  const typed = Number(digits);

  if (digits === "" || Number.isNaN(typed)) {
    return NOT_A_NUMBER;
  }

  return typed;
}

/* The typed hourly rate in whole cents. */
function rateCents(text: string): number {
  const dollars = typedNumber(text);

  if (dollars === NOT_A_NUMBER) {
    return NOT_A_NUMBER;
  }

  return toCents(dollars);
}

/** Which of a form's fields a save sends besides the ones every form has. */
export interface ClientFormParts {
  /** The hourly rate and the payment terms. Left out, the client keeps its own. */
  billing: boolean;

  /** The owner. Left out when the app has no users hook, and the client keeps its own. */
  owner: boolean;
}

/**
 * What saveClient takes for a form. A rate or terms that is not a number
 * becomes -1, which saveClient refuses with a message for that field. A
 * form with no billing part sends no rate and no terms, and a form with no
 * owner part sends no owner.
 */
export function toNewClient(
  form: ClientFormState,
  parts: ClientFormParts = { billing: true, owner: false },
): NewClient {
  return {
    id: form.id === "" ? undefined : form.id,
    name: form.name,
    billingEmail: form.billingEmail,
    addressLine1: form.addressLine1,
    addressLine2: form.addressLine2,
    city: form.city,
    region: form.region,
    postalCode: form.postalCode,
    country: form.country,
    defaultRateCents: parts.billing ? rateCents(form.rate) : undefined,
    paymentTermsDays: parts.billing ? typedNumber(form.terms) : undefined,
    lifecycle: parseLifecycle(form.lifecycle) ?? undefined,
    ownerUserId: parts.owner ? form.ownerUserId || null : undefined,
    note: form.note,
  };
}

/** The fields of the contact form. With an id the form changes that contact. */
export interface ContactFormState {
  id: string;
  name: string;
  title: string;
  email: string;
  phone: string;
  isPrimary: boolean;
  open: boolean;
  saving: boolean;
  errors: FieldErrors<NewContact>;
  error: string;
}

export function blankContactForm(): ContactFormState {
  return {
    id: "",
    name: "",
    title: "",
    email: "",
    phone: "",
    isPrimary: false,
    open: false,
    saving: false,
    errors: {},
    error: "",
  };
}

export function contactFormOf(contact: Contact): ContactFormState {
  return {
    ...blankContactForm(),
    id: contact.id,
    name: contact.name,
    title: contact.title ?? "",
    email: contact.email ?? "",
    phone: contact.phone ?? "",
    isPrimary: contact.isPrimary,
  };
}

/** What saveContact takes for a form on the page of the client with clientId. */
export function toNewContact(form: ContactFormState, clientId: string): NewContact {
  return {
    id: form.id === "" ? undefined : form.id,
    clientId,
    name: form.name,
    title: form.title,
    email: form.email,
    phone: form.phone,
    isPrimary: form.isPrimary,
  };
}
