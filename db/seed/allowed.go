package main

import (
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"
)

// The Supabase project everyone develops against, halation-dev. It is also in .env.example,
// and a test checks that the two are the same.
const devProject = "ihwyhohmpizodillaocp"

var thisComputer = []string{"localhost", "127.0.0.1", "::1"}

// checkAllowed refuses every database except the ones that made-up data may go into.
// It is a list of what is allowed, because a list of what is not would let through anything we forgot.
//
// It looks at the parts pgx will really connect with, never at the text of the address.
// A project's name in the password or the database name proves nothing.
func checkAllowed(config *pgx.ConnConfig) error {
	// pgx tries the other hosts when the first does not answer, so the one we checked might not be the one we change.
	for _, other := range config.Fallbacks {
		if other.Host != config.Host {
			return errors.New("DATABASE_URL names more than one host. Use an address with one")
		}
	}
	// Supabase's pooler lets an option name the project, and then ignores the one in the user name.
	if config.RuntimeParams["options"] != "" {
		return errors.New("DATABASE_URL (or PGOPTIONS) sets \"options\", which can lead to another database. Remove it")
	}
	if !isThisComputer(config.Host) && !isDevProject(config.Host, config.User) {
		return fmt.Errorf("%s as %s is not a database for made-up data. Only one on this computer or halation-dev is", config.Host, config.User)
	}
	return nil
}

func isThisComputer(host string) bool {
	return slices.Contains(thisComputer, host)
}

// isDevProject knows the two kinds of address Supabase gives a project.
func isDevProject(host, user string) bool {
	// The direct address has the project in the host.
	if host == "db."+devProject+".supabase.co" {
		return true
	}
	// The pooler has one host for many projects, and the user says which.
	return strings.HasSuffix(host, ".pooler.supabase.com") && user == "postgres."+devProject
}
