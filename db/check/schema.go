package main

import (
	"io/fs"
	"regexp"
	"slices"
	"strconv"
)

// table is one table the app's queries name, with its columns, as lib/db/schema.ts has it.
type table struct {
	name    string
	columns []string
}

var (
	// pgTable("logs", ...
	tableStart = regexp.MustCompile(`pgTable\(\s*"(\w+)"`)
	// watchedOn: date("watched_on"), or rating: numeric(). Without a name in quotes, the column has the key's name.
	columnLine = regexp.MustCompile(`(?m)^\s+(\w+): \w+\((?:"(\w+)")?`)
)

// tablesIn reads the tables and their columns out of the text of lib/db/schema.ts.
//
// It reads the file as text and knows only the two shapes above. TestTheSchemaFileIsReadWhole compares what it finds
// with a migrated database, so a column written some other way fails "npm run db:test" and is not passed over here.
func tablesIn(schema string) []table {
	var tables []table
	starts := tableStart.FindAllStringSubmatchIndex(schema, -1)
	for i, start := range starts {
		end := len(schema)
		if i+1 < len(starts) {
			end = starts[i+1][0]
		}
		found := table{name: schema[start[2]:start[3]]}
		for _, column := range columnLine.FindAllStringSubmatch(schema[start[1]:end], -1) {
			key, name := column[1], column[2]
			if name == "" {
				name = key
			}
			found.columns = append(found.columns, name)
		}
		tables = append(tables, found)
	}
	return tables
}

// migration is one file in db/migrations: its number, which is what the database keeps, and its name.
type migration struct {
	version int64
	file    string
}

var migrationName = regexp.MustCompile(`^(\d+)_.*\.sql$`)

// migrationsIn lists the migration files, the oldest first.
func migrationsIn(files fs.FS) ([]migration, error) {
	entries, err := fs.ReadDir(files, ".")
	if err != nil {
		return nil, err
	}
	var found []migration
	for _, entry := range entries {
		name := migrationName.FindStringSubmatch(entry.Name())
		if name == nil {
			continue
		}
		version, err := strconv.ParseInt(name[1], 10, 64)
		if err != nil {
			return nil, err
		}
		found = append(found, migration{version: version, file: entry.Name()})
	}
	slices.SortFunc(found, func(a, b migration) int { return int(a.version - b.version) })
	return found, nil
}
