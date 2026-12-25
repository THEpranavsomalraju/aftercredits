-- What an import added besides its logs (#358): the films it put in Want to watch, the lists it made, what it put
-- back from our own download, and the logs it gave a watch date, as they were and as it left them. The shape is
-- ImportRecord in lib/import/trail.ts. Undo reads it, so an import can be undone whole from any browser.
--
-- Empty for every import made before this column, and again once an import has been undone. Nothing is filled in here.
--
-- It can hold what a person wrote on a log. Never show it to anyone but the person whose import it is.
--
-- The number in the size check is a copy of IMPORT_RECORD_MAX_BYTES in lib/config.ts. The tests in db/ compare the two.

-- +goose Up

alter table imports
  add column record jsonb,
  add constraint imports_record_is_object check (record is null or jsonb_typeof(record) = 'object'),
  add constraint imports_record_size check (record is null or pg_column_size(record) <= 4194304);

-- +goose Down

-- Only the tests run this part. It forgets what every import added.
alter table imports
  drop constraint imports_record_size,
  drop constraint imports_record_is_object,
  drop column record;
