-- create work clients
--
-- The companies and people a service business works for, in their own
-- schema. A row of workClients.clients is one client, with the address its
-- invoices are sent to, the hourly rate it is billed and the days it has to
-- pay. A row of workClients.contacts is one person at a client. Money is
-- whole cents.
--
-- Every statement can run twice without error, and names only the
-- workClients schema.

create schema if not exists workClients;

-- active is a client the business works for now. archived is a client kept
-- for its history and left out of the lists a person picks a client from.
do $$
begin
  create type workClients.clientStatus as enum ('active', 'archived');
exception
  when duplicate_object then null;
end;
$$;

-- Where a client is in its life with the business. lead is a company that
-- asked or was found, prospect is one the business is selling to, customer
-- is one that buys, and former is one that stopped.
do $$
begin
  create type workClients.clientLifecycle as enum ('lead', 'prospect', 'customer', 'former');
exception
  when duplicate_object then null;
end;
$$;

create or replace function workClients.touchUpdatedAt()
returns trigger
language plpgsql
as $$
begin
  new.updatedAt = now();
  return new;
end;
$$;

create table if not exists workClients.clients (
  id uuid primary key default uuidGenerateV7(),
  createdAt timestamptz not null default now(),
  updatedAt timestamptz not null default now(),
  name text not null check (name <> ''),

  -- Where invoices are sent. Null when the client has none yet.
  billingEmail text check (billingEmail <> ''),

  -- The address printed on an invoice. A part the client does not have is
  -- null, never ''.
  addressLine1 text check (addressLine1 <> ''),
  addressLine2 text check (addressLine2 <> ''),
  city text check (city <> ''),
  region text check (region <> ''),
  postalCode text check (postalCode <> ''),
  country text check (country <> ''),

  -- The hourly rate billed when a task and its project name none. bigint,
  -- because an integer of cents stops at about $21 million.
  defaultRateCents bigint not null,

  -- The days the client has to pay an invoice, as in "Net 30".
  paymentTermsDays integer not null default 30,
  status workClients.clientStatus not null default 'active',

  -- An identity.users.id of a client who can sign in. It is another
  -- package's row, so it has no foreign key. Null for a client with no
  -- sign-in.
  userId uuid,

  -- A client the business added by hand is one it works for, so the default
  -- is customer.
  lifecycle workClients.clientLifecycle not null default 'customer',

  -- An identity.users.id of the person at the business who looks after the
  -- client. It is another package's row, so it has no foreign key. Null for
  -- a client nobody owns.
  ownerUserId uuid,

  -- What the business wrote down about the client. Null when nothing.
  note text check (note <> ''),

  constraint clientsDefaultRate check (defaultRateCents >= 0),
  constraint clientsPaymentTerms check (paymentTermsDays between 0 and 365)
);

-- Two clients cannot share a name, whatever its capitals.
create unique index if not exists clientsName on workClients.clients (lower(name));

create index if not exists clientsStatus on workClients.clients (status);

create index if not exists clientsLifecycle on workClients.clients (lifecycle);

create index if not exists clientsOwnerUserId on workClients.clients (ownerUserId);

-- A user signs in as one client at most.
create unique index if not exists clientsUserId on workClients.clients (userId)
  where userId is not null;

create or replace trigger clientsTouchUpdatedAt
  before update on workClients.clients
  for each row execute function workClients.touchUpdatedAt();

create table if not exists workClients.contacts (
  id uuid primary key default uuidGenerateV7(),
  createdAt timestamptz not null default now(),
  updatedAt timestamptz not null default now(),

  -- A contact is part of its client, and is deleted with it.
  clientId uuid not null references workClients.clients (id) on delete cascade,
  name text not null check (name <> ''),
  title text check (title <> ''),
  email text check (email <> ''),
  phone text check (phone <> ''),

  -- The person the business writes to first.
  isPrimary boolean not null default false
);

create index if not exists contactsClientId on workClients.contacts (clientId);

-- The order the list of every contact is read in.
create index if not exists contactsName on workClients.contacts (lower(name), id);

-- An import and a new lead look a person up by email, whatever its capitals.
create index if not exists contactsEmail on workClients.contacts (lower(email))
  where email is not null;

-- A client has one primary contact at most.
create unique index if not exists contactsPrimary on workClients.contacts (clientId)
  where isPrimary;

create or replace trigger contactsTouchUpdatedAt
  before update on workClients.contacts
  for each row execute function workClients.touchUpdatedAt();
